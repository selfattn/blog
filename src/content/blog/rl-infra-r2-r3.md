---
title: "RL Infra 中的 R2 与 R3"
description: "从 MoE 的路由一致性出发，理解 PPO 训练里 R2（Vanilla Routing Replay）和 R3（Rollout Routing Replay）分别对齐哪两次计算。"
pubDate: 2026-12-20
tags: ["RL", "RL Infra", "MoE", "PPO"]
pathStage: "rl-infra"
pathOrder: 1
---

> R2（Vanilla Routing Replay）和 R3（Rollout Routing Replay）都是在控制 PPO ratio 的比较条件：尽量只让 ratio 反映策略参数本身的连续变化，而不是让专家路径的离散跳变主导结果。

## 1. 为什么需要 Routing Replay

在 MoE（Mixture of Experts）模型中，每一层的 router 都会为 token 选择专家。自回归生成时，模型借助 KV Cache 逐 token 解码；虽然不会重新计算完整的历史序列，但每个新 token 仍需经过各层，并在 MoE 层执行路由。

PPO 需要比较新旧策略在同一批 token 上的概率：

$$
r_t(\theta)=\frac{\pi_\theta(a_t\mid s_t)}{\pi_{\theta_{\text{old}}}(a_t\mid s_t)}=\exp\left(\log\pi_\theta(a_t\mid s_t)-\log\pi_{\theta_{\text{old}}}(a_t\mid s_t)\right)
$$

其中，\(\theta_{\text{old}}\) 是采集 rollout 时使用的旧策略参数，\(\theta\) 是当前正在优化的策略参数。

如果新旧策略在重算 log-prob 时将同一个 token 路由到了不同专家，概率差异中就会混入离散路由变化带来的扰动。即使模型参数只发生了小幅更新，PPO ratio 也可能明显偏离 1，进而频繁触发 clipping。重要性采样只能修正策略概率分布的变化，无法消除由不一致路由引入的计算偏差。

Routing Replay 的作用，就是在需要比较的前向计算之间记录并复用路由结果，使概率比较建立在一致的专家路径上，从而降低方差并提高训练稳定性。

## 2. PPO 的简化流程

```python
# 使用 theta_old 采集一次昂贵的 rollout
rollout_batch = infer_engine.generate(prompts)

# 记录或通过训练引擎重算旧策略的 log-prob
old_logprobs = compute_old_logprobs(rollout_batch, theta_old)

# 将同一批 rollout 数据复用若干个 epoch，并拆成 mini-batch 训练
for epoch in range(num_ppo_epochs):
    for mini_batch in split_and_shuffle(rollout_batch):
        new_logprobs = train_engine.forward(mini_batch, theta)
        ratio = exp(new_logprobs - old_logprobs[mini_batch])
        loss = ppo_clipped_loss(ratio, mini_batch.advantages)

        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
```

rollout 通常由 vLLM、SGLang 等推理引擎以自回归方式生成。旧策略和当前策略的 log-prob 计算则基于已经生成的 token，使用 teacher forcing 完成。

一次 rollout 的成本较高，因此 PPO 通常会将采集到的数据拆成多个 mini-batch，并训练多个 epoch。这样做主要有三个原因：

1. 提高 rollout 数据的复用率和样本效率；
2. 降低单次前向、反向传播的显存需求；
3. 利用 mini-batch SGD 获得更平滑、可控的参数更新。

训练 epoch 也不能无限增加。参数离采集数据时使用的 \(\theta_{\text{old}}\) 越远，数据的 off-policy 程度越高，PPO 的重要性采样方差也越大。

## 3. PPO 中需要对齐的三次计算

这里涉及三次策略概率计算：

1. **Rollout 推理**：推理引擎使用 \(\theta_{\text{old}}\) 自回归生成 token；
2. **旧策略重算**：训练引擎使用 \(\theta_{\text{old}}\)，通过 teacher forcing 计算生成 token 的旧 log-prob；
3. **当前策略前向**：训练引擎使用更新中的 \(\theta\)（也可记作 \(\theta_{\text{new}}\)），通过 teacher forcing 计算新 log-prob。

这三次计算可能因为以下原因产生不同的 MoE 路由：

- 推理引擎与训练引擎的实现、数值精度或并行方式不同；
- \(\theta_{\text{old}}\) 与更新后的 \(\theta_{\text{new}}\) 参数不同；
- router 分数接近决策边界时，微小的数值差异就可能改变 Top-K 专家选择。

## 4. R2 与 R3

按照本文使用的定义：

- **R3（Rollout Routing Replay）**：记录 rollout 推理时的路由，并在训练引擎重算旧策略 log-prob 时复用。它主要解决推理引擎与训练引擎之间的路由不一致。
- **R2（Vanilla Routing Replay）**：记录训练引擎使用 \(\theta_{\text{old}}\) 计算时的路由，并在 \(\theta_{\text{new}}\) 前向时复用。它主要解决参数更新前后新旧策略的路由不一致。

## 参考

- [小红书原文：RL infra中的 R2 和 R3](https://www.xiaohongshu.com/explore/6a870f6e000000003b017287)
