import type { Unit, UnitType } from '../game/types';

export const CELL_COLS = 'ABCDEFGHIJK';
export const CELL_ROWS = 7;

export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** mm:ss with ceil so the clock starts at 05:00 and reaches 00:00 exactly when time is up. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export type BattlePhase = '拂晓' | '上午' | '正午' | '下午' | '黄昏' | '夜晚';

export function getBattleClock(remainingMs: number, durationMs: number): { clock: string; phase: BattlePhase } {
  const elapsed = clamp(durationMs - remainingMs, 0, durationMs);
  const fraction = durationMs > 0 ? elapsed / durationMs : 0;
  // 05:00 → 17:00 across the match.
  const totalMinutes = Math.floor(fraction * 12 * 60);
  const minutesOfDay = 5 * 60 + totalMinutes;
  const hour = Math.floor(minutesOfDay / 60);
  const minute = minutesOfDay % 60;
  return {
    clock: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    phase: phaseForHour(hour),
  };
}

export function phaseForHour(hour: number): BattlePhase {
  if (hour >= 5 && hour < 7) return '拂晓';
  if (hour >= 7 && hour < 11) return '上午';
  if (hour >= 11 && hour < 13) return '正午';
  if (hour >= 13 && hour < 17) return '下午';
  if (hour >= 17 && hour < 19) return '黄昏';
  return '夜晚';
}

export const TYPE_CHAR: Record<UnitType, string> = {
  commander: '司',
  division: '师',
  regiment: '团',
  battalion: '营',
  platoon: '排',
};

type UnitCodeFields = Pick<Unit, 'type' | 'division' | 'regiment' | 'battalion' | 'platoon'>;

/** 单位在全军中的数字番号（师为 1–3；团/营/排为 1–9；司令官为空字符串）。 */
export function unitNumberLabel(unit: UnitCodeFields): string {
  switch (unit.type) {
    case 'division':
      return String(unit.division ?? '');
    case 'regiment':
      return String(unit.regiment ?? '');
    case 'battalion':
      return String(unit.battalion ?? '');
    case 'platoon':
      return String(unit.platoon ?? '');
    default:
      return '';
  }
}

/**
 * 地图/速查用的短番号：6营、2师、6团、6排、司。
 * 这些写法都能直接用于命令；完整番号（如 2师3营）见悬停小窗与战斗序列。
 */
export function unitShortDesignation(unit: UnitCodeFields): string {
  if (unit.type === 'commander') return TYPE_CHAR.commander;
  return `${unitNumberLabel(unit)}${TYPE_CHAR[unit.type]}`;
}

export const TYPE_FULL_LABEL: Record<UnitType, string> = {
  commander: '司令官',
  division: '师部',
  regiment: '团部',
  battalion: '营部',
  platoon: '排',
};

export const POSTURE_LABEL: Record<string, string> = {
  hold: '待命',
  defend: '防守',
  attack: '进攻',
  move: '行进',
  recon: '侦察',
  retreat: '撤退',
  breakout: '突围',
  rally: '收拢',
};

export interface UnitStatus {
  text: string;
  tone: 'idle' | 'active' | 'attack' | 'defend' | 'recon' | 'routed' | 'done';
}

export function getUnitStatus(unit: Unit): UnitStatus {
  if (unit.state === 'routed') {
    if (unit.order?.kind === 'rally' && unit.order.status === 'active') {
      return { text: '收拢中', tone: 'routed' };
    }
    return { text: '打散 · 后撤', tone: 'routed' };
  }
  const order = unit.order;
  if (!order) return { text: '待命', tone: 'idle' };
  const target = order.targetKey ? ` ${order.targetKey}` : '';
  if (order.status === 'active') {
    if (order.kind === 'attack') return { text: `进攻${target}`, tone: 'attack' };
    if (order.kind === 'defend') return { text: `防守${target}`, tone: 'defend' };
    if (order.kind === 'recon') return { text: `侦察${target}`, tone: 'recon' };
    if (order.kind === 'rally') return { text: '收拢中', tone: 'active' };
    if (order.kind === 'hold') return { text: `待命${target}`, tone: 'idle' };
    return { text: `${POSTURE_LABEL[order.kind]}${target}`, tone: 'active' };
  }
  if (order.status === 'completed') {
    if (order.kind === 'recon') return { text: `侦察${target}`, tone: 'recon' };
    if (order.kind === 'defend' || order.kind === 'attack') return { text: `固守${target}`, tone: 'defend' };
    if (order.kind === 'rally') return { text: '收拢完成', tone: 'idle' };
    return { text: `待命${target}`, tone: 'idle' };
  }
  return { text: POSTURE_LABEL[unit.posture] ?? '待命', tone: 'idle' };
}

export function isChainBroken(unit: Unit, units: Record<string, Unit>): boolean {
  if (!unit.parentId) return false;
  const parent = units[unit.parentId];
  return !parent || parent.strength <= 0;
}

export function activeOrderCount(units: Unit[], side: 'blue' | 'red'): number {
  return units.filter((unit) => unit.side === side && unit.strength > 0 && unit.order?.status === 'active').length;
}

export function countByType(units: Unit[], type: UnitType): number {
  return units.filter((unit) => unit.type === type).length;
}

export const EMPTY_TYPE_COUNTS: Record<UnitType, number> = {
  commander: 0,
  division: 0,
  regiment: 0,
  battalion: 0,
  platoon: 0,
};

export function tallyTypes(units: Unit[]): Record<UnitType, number> {
  const counts = { ...EMPTY_TYPE_COUNTS };
  for (const unit of units) counts[unit.type] += 1;
  return counts;
}
