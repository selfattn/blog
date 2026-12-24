import type { PostEntry } from '../types';

export const pathStages = [
  {
    id: 'experiments',
    title: '从直觉入门，动手看实验',
    description: '先用三个问题认识强化学习，再从悬崖、冰面和倒立摆理解不同算法。',
  },
  {
    id: 'policy',
    title: '走向策略优化',
    description: '从策略梯度出发，继续探索 Actor-Critic、GAE 与 PPO。',
  },
  {
    id: 'kl',
    title: 'KL 与策略约束',
    description: '从 KL 散度的定义与工程实现，到 PPO / RLHF / GRPO 里把它放进 reward 还是 loss。',
  },
  {
    id: 'deep-rl',
    title: '走向深度 RL',
    description: '从确定性策略与随机策略出发，看 DQN 如何学最优 Q，再看 DDPG 和 TD3 如何在连续动作里做 actor-critic。',
  },
  {
    id: 'rl-infra',
    title: 'RL Infra',
    description: '从 MoE 的路由一致性出发，理解 PPO 训练里 R2 与 R3 的 Routing Replay。',
  },
  {
    id: 'engineering',
    title: 'Agent 与工程',
    description: '从算法走向真实系统：用 Harbor 统一任务、环境、评测与训练轨迹。',
  },
] as const;

export function getReadingPath(posts: PostEntry[]) {
  return pathStages
    .map((stage) => {
      const stagePosts = posts
        .filter((post) => post.data.pathStage === stage.id)
        .sort((a, b) => (a.data.pathOrder ?? 999) - (b.data.pathOrder ?? 999));
      const overview = stagePosts.find((post) => (post.data.pathOrder ?? 999) === 0);

      return {
        ...stage,
        overview,
        posts: stagePosts.filter((post) => post !== overview),
      };
    })
    .filter((stage) => stage.posts.length > 0 || stage.overview);
}
