/**
 * 测试公共 helper：安静状态（关闭 AI 规划、清空订单）、摆位、提交/推进封装。
 * 仅测试使用；引擎本身不依赖这些辅助。
 */
import {
  advanceNode,
  createGame,
  keyToCoord,
  previewCommand,
  submitCommand,
} from '../../src/game';
import type {
  Coord,
  GameConfig,
  GameState,
  SubmitResult,
  Unit,
} from '../../src/game';

export { advanceNode, createGame, previewCommand, submitCommand };

/** 创建一局“安静”的对局：AI 不再重新规划、所有订单清空（便于精确控制初始局面）。 */
export function quietState(overrides: Partial<GameConfig> = {}): GameState {
  const state = createGame({
    durationSec: 300,
    backyard: true,
    difficulty: 'veteran',
    seed: 7,
    ...overrides,
  });
  state.ai.nextPlanNode = 1_000_000;
  state.nextBatchId = 1;
  for (const u of Object.values(state.units)) {
    u.order = null;
    u.posture = 'hold';
    u.fatigue = 0;
  }
  return state;
}

/** 清空全部订单与打散/疲惫状态（不动位置与兵力）。 */
export function clearOrders(state: GameState): void {
  for (const u of Object.values(state.units)) {
    u.order = null;
    u.posture = 'hold';
    u.fatigue = 0;
  }
}

/** 把某单位摆到指定格（可选覆盖属性）。 */
export function put(
  state: GameState,
  unitId: string,
  cell: string,
  patch: Partial<Unit> = {},
): Unit {
  const c: Coord | null = keyToCoord(cell);
  if (!c) throw new Error(`bad cell ${cell}`);
  const u = state.units[unitId];
  if (!u) throw new Error(`bad unit ${unitId}`);
  u.cell = { col: c.col, row: c.row };
  u.order = null;
  u.fatigue = 0;
  Object.assign(u, patch);
  return u;
}

/**
 * 隔离战场：把不在 keepIds 中的单位全部标记为已歼灭（保留双方司令官，避免触发胜负）。
 * 用于精确验证移动/战斗公式；观察与统计会在 advanceNode 时重算。
 */
export function isolate(state: GameState, keepIds: string[]): void {
  const keep = new Set<string>([...keepIds, 'blue-cmd', 'red-cmd']);
  for (const u of Object.values(state.units)) {
    if (!keep.has(u.id)) wipe(state, u.id);
  }
}

/** 将单位标记为已歼灭（兵力 0、取消订单）。 */
export function wipe(state: GameState, unitId: string): Unit {
  const u = state.units[unitId];
  if (!u) throw new Error(`bad unit ${unitId}`);
  u.strength = 0;
  if (u.order && u.order.status === 'active') u.order.status = 'cancelled';
  return u;
}

/** 提交命令，断言成功并返回结果（失败时抛出预览错误信息）。 */
export function submitOk(state: GameState, text: string): SubmitResult & { accepted: string[] } {
  const res = submitCommand(state, text);
  if (!res.ok) {
    throw new Error(`submit failed: ${text} => ${res.errors.map((e) => e.message).join(' | ')}`);
  }
  return res;
}

/** 连续推进节点，直到结束或达到上限。 */
export function advanceN(state: GameState, n: number): void {
  for (let i = 0; i < n && !state.ended; i += 1) advanceNode(state);
}

/** 某节点产生的全部战报。 */
export function intelAt(state: GameState, node: number) {
  return state.intel.filter((e) => e.node === node);
}

/** 让 AI 恢复按难度节奏规划（把 nextPlanNode 归零）。 */
export function enableAI(state: GameState): void {
  state.ai.nextPlanNode = 0;
}

export function cellKeyOf(state: GameState, unitId: string): string {
  const u = state.units[unitId];
  return `${'ABCDEFGHIJK'[u.cell.col]}${u.cell.row + 1}`;
}

export function strengthSum(state: GameState, side: 'blue' | 'red'): number {
  let s = 0;
  for (const u of Object.values(state.units)) {
    if (u.side === side) s += u.strength;
  }
  return s;
}
