import type { Difficulty } from './game/types';

export interface GameSettings {
  /** 限时模式（roundLimit === 0）的整局时长。 */
  durationSec: 300 | 600;
  /**
   * 对局轮数：0 = 按整局时长（5/10 分钟）；8 / 12 = 双方各 8 / 12 招，
   * 玩家按 Enter 8 / 12 次后按剩余兵力结算，没有整局倒计时。
   */
  roundLimit: 0 | 8 | 12;
  backyard: boolean;
  difficulty: Difficulty;
}

// 回合部署没有倒计时，由玩家按 Enter 手动结束；默认限时 10 分钟，也可选 8/12 回合。
export const DEFAULT_SETTINGS: GameSettings = {
  durationSec: 600,
  roundLimit: 0,
  backyard: true,
  difficulty: 'veteran',
};

export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  recruit: '新兵',
  veteran: '老练',
  ace: '王牌',
};

export const DIFFICULTY_NOTE: Record<Difficulty, string> = {
  recruit: '反应迟缓，协同较少。适合第一次踏上指挥席。',
  veteran: '会集中两三个营进攻，并尝试小股穿插。标准挑战。',
  ace: '更激进，擅长抓住防线空隙直取后花园。建议熟悉命令后再选。',
};

export const DURATION_LABEL: Record<GameSettings['durationSec'], string> = {
  300: '5 分钟',
  600: '10 分钟',
};

export const ROUND_LIMIT_LABEL: Record<8 | 12, string> = {
  8: '8 回合',
  12: '12 回合',
};

export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
