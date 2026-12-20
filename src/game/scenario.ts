/**
 * 战争模拟器 · 战场常量、初始部署、编制生成与基础 helper
 *
 * 本文件不依赖其他游戏模块；parser / orders / engine / ai 都从这里取基础事实。
 */
import type {
  CellKey,
  Coord,
  GameState,
  PostPoint,
  Posture,
  Side,
  Unit,
  UnitType,
} from './types';

// ---------------------------------------------------------------------------
// 基础常量
// ---------------------------------------------------------------------------

/** 自动模式下一个节点固定 4 秒；turn 模式下节点由玩家按 Enter 手动推进（旧的正数 turnLimitMs 仍兼容窗口到期推进）。 */
export const NODE_MS = 4000;
/**
 * 部署回合的默认/最大等待上限（毫秒，2 分钟）。
 * 注意：当前 UI 传 turnLimitMs=0，表示“手动结束回合”，不启用部署倒计时；
 * 该常量保留给引擎默认值、兼容旧窗口行为与测试使用。
 */
export const TURN_LIMIT_MS = 120_000;
/** 地图 11 列（A–K）。 */
export const MAP_COLS = 11;
/** 地图 7 行（1–7）。 */
export const MAP_ROWS = 7;
/**
 * 四个固定阵地/集结点：A、B 在北侧（E2 / F2），C、D 在南侧（E5 / F5）。
 * 地图上始终显示 A阵地–D阵地；位于某阵地格上的我方单位组成同名“集团”，
 * 可用 `C集团全部转移到B阵地` 这类命令整体调动；也可以直接让部队前往 A–D 阵地。
 * 注意：阵地与格坐标不同（A阵地在 E2，而不是 A 列）；命令里用 `A阵地 / A点` 与 `A5区` 区分。
 */
export const POSTS: PostPoint[] = [
  { id: 'A', name: 'A阵地', cell: { col: 4, row: 1 } },
  { id: 'B', name: 'B阵地', cell: { col: 5, row: 1 } },
  { id: 'C', name: 'C阵地', cell: { col: 4, row: 4 } },
  { id: 'D', name: 'D阵地', cell: { col: 5, row: 4 } },
];

export function postById(id: string): PostPoint | undefined {
  return POSTS.find((post) => post.id === id.toUpperCase());
}

export function postAt(cell: Coord): PostPoint | undefined {
  return POSTS.find((post) => post.cell.col === cell.col && post.cell.row === cell.row);
}

/** 每方初始总兵力。 */
export const INITIAL_STRENGTH = 7500;
/** 每方单位总数。 */
export const UNITS_PER_SIDE = 31;

export const COLS = 'ABCDEFGHIJK';
export const ROWS = '1234567';
export const UNIT_TYPES: UnitType[] = ['commander', 'division', 'regiment', 'battalion', 'platoon'];

/** 单位类型标签（敌方情报只展示类型与估计兵力，不展示番号）。 */
export const UNIT_TYPE_LABEL: Record<UnitType, string> = {
  commander: '司令官',
  division: '师部',
  regiment: '团部',
  battalion: '营部',
  platoon: '排',
};

/** 行动/姿态的中文文本。 */
export const ORDER_LABEL: Record<Posture, string> = {
  attack: '进攻',
  move: '行进',
  defend: '防守',
  hold: '待命',
  recon: '侦察',
  retreat: '撤退',
  breakout: '突围',
  rally: '收拢',
};

/** 每类单位的初始数量。 */
export const INITIAL_COUNTS: Record<UnitType, number> = {
  commander: 1,
  division: 3,
  regiment: 9,
  battalion: 9,
  platoon: 9,
};

/** 单位基础属性表（严格按 CONTRACT §3）。 */
export interface UnitStats {
  maxStrength: number;
  attackFactor: number;
  speed: number;
  detection: number;
}

export const UNIT_STATS: Record<UnitType, UnitStats> = {
  commander: { maxStrength: 120, attackFactor: 0.5, speed: 1, detection: 1 },
  division: { maxStrength: 300, attackFactor: 0.45, speed: 1, detection: 1 },
  regiment: { maxStrength: 200, attackFactor: 0.55, speed: 1, detection: 1 },
  battalion: { maxStrength: 400, attackFactor: 1.0, speed: 1, detection: 1 },
  platoon: { maxStrength: 120, attackFactor: 0.35, speed: 2, detection: 2 },
};

/** 攻击输出姿态系数 postureOut。 */
export const POSTURE_OUT: Record<Posture, number> = {
  attack: 1.15,
  defend: 1.0,
  hold: 0.9,
  move: 0.85,
  recon: 0.55,
  retreat: 0.45,
  breakout: 0.45,
  rally: 0.35,
};

/** 受击易伤姿态系数 postureIn。 */
export const POSTURE_IN: Record<Posture, number> = {
  defend: 0.78,
  hold: 0.86,
  attack: 0.95,
  move: 0.95,
  recon: 0.92,
  retreat: 1.0,
  breakout: 1.05,
  rally: 1.1,
};

/** 未接敌时按姿态恢复组织度（rally 为 16；其余见 CONTRACT §5.1）。 */
export const RECOVERY_BY_POSTURE: Record<Posture, number> = {
  rally: 16,
  defend: 7,
  hold: 6,
  recon: 5,
  attack: 3,
  move: 3,
  retreat: 3,
  breakout: 3,
};

// ---------------------------------------------------------------------------
// 坐标 helper
// ---------------------------------------------------------------------------

/** 坐标 → 格键，如 {col:0,row:0} → "A1"。 */
export function coordToKey(c: Coord): CellKey {
  return `${COLS[c.col]}${c.row + 1}`;
}

/** cellId 为 coordToKey 的别名，供 UI / 外部使用。 */
export const cellId = coordToKey;

/** 格键 → 坐标，如 "A5" → {col:0,row:4}。非法格键返回 null。 */
export function keyToCoord(key: string): Coord | null {
  const m = /^([A-K])([1-7])$/.exec(key.trim().toUpperCase());
  if (!m) return null;
  return { col: COLS.indexOf(m[1]), row: Number(m[2]) - 1 };
}

/** 格键是否合法（A1–K7）。 */
export function isValidCellKey(key: string): boolean {
  return keyToCoord(key) !== null;
}

/** 是否在地图内。 */
export function inBounds(c: Coord): boolean {
  return Number.isInteger(c.col) && Number.isInteger(c.row) && c.col >= 0 && c.col < MAP_COLS && c.row >= 0 && c.row < MAP_ROWS;
}

/** 两格切比雪夫距离。 */
export function chebyshev(a: Coord, b: Coord): number {
  return Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row));
}

/** 两格是否相同。 */
export function coordsEqual(a: Coord, b: Coord): boolean {
  return a.col === b.col && a.row === b.row;
}

/** 切比雪夫距离 ≤ 1（相邻或同格）。 */
export function isAdjacent(a: Coord, b: Coord): boolean {
  return chebyshev(a, b) <= 1;
}

/** 地图全部格子，按行优先（A1, B1, …, K7）排序。 */
export function allCellKeys(): CellKey[] {
  const keys: CellKey[] = [];
  for (let row = 0; row < MAP_ROWS; row += 1) {
    for (let col = 0; col < MAP_COLS; col += 1) {
      keys.push(coordToKey({ col, row }));
    }
  }
  return keys;
}

/** 八方向偏移（含正交与斜向）。 */
export const DIRS8: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

// ---------------------------------------------------------------------------
// 后花园 / 基地
// ---------------------------------------------------------------------------

/** 蓝方后花园：A6, A7, B6, B7。 */
export const BLUE_BACKYARD: Coord[] = [
  { col: 0, row: 5 },
  { col: 0, row: 6 },
  { col: 1, row: 5 },
  { col: 1, row: 6 },
];
/** 红方后花园：J1, J2, K1, K2。 */
export const RED_BACKYARD: Coord[] = [
  { col: 9, row: 0 },
  { col: 9, row: 1 },
  { col: 10, row: 0 },
  { col: 10, row: 1 },
];
/** 蓝方基地/司令部基准格 B6。 */
export const BLUE_BASE: Coord = { col: 1, row: 5 };
/** 红方基地/司令部基准格 J2。 */
export const RED_BASE: Coord = { col: 9, row: 1 };

export const BLUE_BACKYARD_KEYS: ReadonlySet<CellKey> = new Set(BLUE_BACKYARD.map(coordToKey));
export const RED_BACKYARD_KEYS: ReadonlySet<CellKey> = new Set(RED_BACKYARD.map(coordToKey));

/** 己方基地（按方）。 */
export const OWN_BASE: Record<Side, Coord> = { blue: BLUE_BASE, red: RED_BASE };
/** 己方后花园（按方）。 */
export const OWN_BACKYARD: Record<Side, Coord[]> = { blue: BLUE_BACKYARD, red: RED_BACKYARD };
/** 基地格键。 */
export const BASE_KEY: Record<Side, CellKey> = { blue: 'B6', red: 'J2' };

export function enemyOf(side: Side): Side {
  return side === 'blue' ? 'red' : 'blue';
}

export function baseOf(side: Side): Coord {
  return OWN_BASE[side];
}

export function baseKeyOf(side: Side): CellKey {
  return BASE_KEY[side];
}

export function backyardOf(side: Side): Coord[] {
  return OWN_BACKYARD[side];
}

export function backyardKeysOf(side: Side): ReadonlySet<CellKey> {
  return side === 'blue' ? BLUE_BACKYARD_KEYS : RED_BACKYARD_KEYS;
}

/** 某格是否位于该方后花园。 */
export function isInBackyard(side: Side, cell: Coord): boolean {
  return backyardKeysOf(side).has(coordToKey(cell));
}

// ---------------------------------------------------------------------------
// 初始部署
// ---------------------------------------------------------------------------

export type DeployEntry = {
  cell: CellKey;
  type: UnitType;
  /** 全局番号：师 1..3，团/营/排 1..9，司令官为 0。 */
  index: number;
};

/** 蓝方初始部署（CONTRACT §1）。红方为 180° 旋转镜像。 */
export const BLUE_DEPLOYMENT: DeployEntry[] = [
  { cell: 'A1', type: 'regiment', index: 1 },
  { cell: 'A2', type: 'division', index: 1 },
  { cell: 'A3', type: 'regiment', index: 2 },
  { cell: 'A4', type: 'regiment', index: 4 },
  { cell: 'A5', type: 'regiment', index: 5 },
  { cell: 'A6', type: 'regiment', index: 7 },
  { cell: 'A7', type: 'regiment', index: 8 },
  { cell: 'B1', type: 'regiment', index: 3 },
  { cell: 'B2', type: 'regiment', index: 6 },
  { cell: 'B4', type: 'division', index: 2 },
  { cell: 'B5', type: 'division', index: 3 },
  { cell: 'B6', type: 'commander', index: 0 },
  // 9团部驻 B7（蓝方后花园）：后花园 4 格开局均有守军；红方镜像后驻 J1。
  { cell: 'B7', type: 'regiment', index: 9 },
  { cell: 'C1', type: 'battalion', index: 1 },
  { cell: 'C2', type: 'battalion', index: 2 },
  { cell: 'C3', type: 'battalion', index: 3 },
  { cell: 'C4', type: 'battalion', index: 4 },
  { cell: 'C5', type: 'battalion', index: 5 },
  { cell: 'C6', type: 'battalion', index: 6 },
  { cell: 'C7', type: 'battalion', index: 7 },
  { cell: 'E2', type: 'battalion', index: 8 },
  { cell: 'E5', type: 'battalion', index: 9 },
  { cell: 'D1', type: 'platoon', index: 1 },
  { cell: 'D2', type: 'platoon', index: 2 },
  { cell: 'D2', type: 'platoon', index: 8 },
  { cell: 'D3', type: 'platoon', index: 3 },
  { cell: 'D4', type: 'platoon', index: 4 },
  { cell: 'D5', type: 'platoon', index: 5 },
  { cell: 'D5', type: 'platoon', index: 9 },
  { cell: 'D6', type: 'platoon', index: 6 },
  { cell: 'D7', type: 'platoon', index: 7 },
];

/** 180° 旋转镜像：col → 10 - col，row → 6 - row。 */
export function mirrorCoord(c: Coord): Coord {
  return { col: MAP_COLS - 1 - c.col, row: MAP_ROWS - 1 - c.row };
}

/** 红方初始部署。 */
export const RED_DEPLOYMENT: DeployEntry[] = BLUE_DEPLOYMENT.map((d) => {
  const c = keyToCoord(d.cell);
  if (!c) throw new Error(`bad deployment cell: ${d.cell}`);
  return { ...d, cell: coordToKey(mirrorCoord(c)) };
});

// ---------------------------------------------------------------------------
// 编制与命名
// ---------------------------------------------------------------------------

export interface UnitIdentity {
  id: string;
  type: UnitType;
  name: string;
  localName: string;
  division: number | null;
  regiment: number | null;
  battalion: number | null;
  platoon: number | null;
  parentId: string | null;
}

function divisionOf(globalIndex: number): number {
  return Math.floor((globalIndex - 1) / 3) + 1;
}

function localOf(globalIndex: number): number {
  return ((globalIndex - 1) % 3) + 1;
}

/** 按编制生成某方某单位的身份信息（ID / 名称 / 番号 / 上级）。 */
export function makeUnitIdentity(side: Side, type: UnitType, index: number): UnitIdentity {
  const prefix = side;
  if (type === 'commander') {
    return {
      id: `${prefix}-cmd`,
      type,
      name: '司令官',
      localName: '司令官',
      division: null,
      regiment: null,
      battalion: null,
      platoon: null,
      parentId: null,
    };
  }
  if (type === 'division') {
    return {
      id: `${prefix}-div-${index}`,
      type,
      name: `${index}师部`,
      localName: `${index}师部`,
      division: index,
      regiment: null,
      battalion: null,
      platoon: null,
      parentId: null,
    };
  }
  if (type === 'regiment') {
    const division = divisionOf(index);
    const local = localOf(index);
    return {
      id: `${prefix}-reg-${index}`,
      type,
      name: `${division}师${local}团部`,
      localName: `${local}团部`,
      division,
      regiment: index,
      battalion: null,
      platoon: null,
      parentId: `${prefix}-div-${division}`,
    };
  }
  if (type === 'battalion') {
    const division = divisionOf(index);
    const local = localOf(index);
    return {
      id: `${prefix}-bn-${index}`,
      type,
      name: `${division}师${local}营`,
      localName: `${local}营`,
      division,
      regiment: index,
      battalion: index,
      platoon: null,
      parentId: `${prefix}-reg-${index}`,
    };
  }
  // platoon
  const division = divisionOf(index);
  const local = localOf(index);
  return {
    id: `${prefix}-pl-${index}`,
    type,
    name: `${division}师${local}营1排`,
    localName: '1排',
    division,
    regiment: index,
    battalion: index,
    platoon: index,
    parentId: `${prefix}-bn-${index}`,
  };
}

/** 生成一个初始单位（满编、组织度 100、待命、无订单）。 */
export function makeUnit(side: Side, type: UnitType, index: number, cell: Coord, idPrefix?: string): Unit {
  const identity = makeUnitIdentity(side, type, index);
  if (idPrefix) {
    // 测试 / 扩展用：允许自定义 id 前缀，但编制字段保持一致。
    const suffix = identity.id.slice(side.length);
    identity.id = `${idPrefix}${suffix}`;
    if (identity.parentId) identity.parentId = `${idPrefix}${identity.parentId.slice(side.length)}`;
  }
  const stats = UNIT_STATS[type];
  return {
    id: identity.id,
    side,
    type,
    name: identity.name,
    localName: identity.localName,
    division: identity.division,
    regiment: identity.regiment,
    battalion: identity.battalion,
    platoon: identity.platoon,
    parentId: identity.parentId,
    cell: { col: cell.col, row: cell.row },
    strength: stats.maxStrength,
    maxStrength: stats.maxStrength,
    org: 100,
    state: 'normal',
    posture: 'hold',
    order: null,
    fatigue: 0,
    speed: stats.speed,
    detection: stats.detection,
    attackFactor: stats.attackFactor,
    isCommander: type === 'commander',
  };
}

/** 单元 ID 的规范顺序：司令官、师部、团部、营、排。 */
export function unitIdsForSide(side: Side): string[] {
  const ids: string[] = [`${side}-cmd`];
  for (let i = 1; i <= 3; i += 1) ids.push(`${side}-div-${i}`);
  for (let i = 1; i <= 9; i += 1) ids.push(`${side}-reg-${i}`);
  for (let i = 1; i <= 9; i += 1) ids.push(`${side}-bn-${i}`);
  for (let i = 1; i <= 9; i += 1) ids.push(`${side}-pl-${i}`);
  return ids;
}

/** 生成双方 62 个初始单位（含位置）。 */
export function createInitialUnits(): { units: Record<string, Unit>; unitIds: string[] } {
  const units: Record<string, Unit> = {};
  const unitIds: string[] = [];

  const deploy = (side: Side, table: DeployEntry[]): void => {
    // 先按规范顺序生成，再落位，确保 unitIds 顺序稳定。
    const sideIds = unitIdsForSide(side);
    const seen = new Set<string>();
    for (const entry of table) {
      const cell = keyToCoord(entry.cell);
      if (!cell) throw new Error(`bad deployment cell: ${entry.cell}`);
      const identity = makeUnitIdentity(side, entry.type, entry.index);
      if (seen.has(identity.id)) throw new Error(`duplicate deployment: ${identity.id}`);
      seen.add(identity.id);
      units[identity.id] = makeUnit(side, entry.type, entry.index, cell);
    }
    for (const id of sideIds) {
      if (!seen.has(id)) throw new Error(`missing deployment: ${id}`);
    }
    unitIds.push(...sideIds);
  };

  deploy('blue', BLUE_DEPLOYMENT);
  deploy('red', RED_DEPLOYMENT);
  return { units, unitIds };
}

// ---------------------------------------------------------------------------
// 阵营/标记 helper
// ---------------------------------------------------------------------------

/** 存活判定：兵力 > 0。 */
export function isAlive(unit: Unit): boolean {
  return unit.strength > 0;
}

/** 单位当前侦察半径：基础 + 侦察姿态 +1。 */
export function detectionRadius(unit: Unit): number {
  return unit.detection + (unit.posture === 'recon' ? 1 : 0);
}

/** 估计兵力：四舍五入到 10；≤100 时可取 5。 */
export function estimateStrength(strength: number): number {
  if (strength <= 0) return 0;
  if (strength <= 100) return Math.max(5, Math.round(strength / 5) * 5);
  return Math.round(strength / 10) * 10;
}

/** 千分位数字，如 3420 → "3,420"。 */
export function formatNumber(n: number): string {
  const rounded = Math.round(n);
  const sign = rounded < 0 ? '-' : '';
  const digits = String(Math.abs(rounded));
  let out = '';
  for (let i = 0; i < digits.length; i += 1) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ',';
    out += digits[i];
  }
  return sign + out;
}

// ---------------------------------------------------------------------------
// 时钟：05:00–17:00 映射到对局进度
// ---------------------------------------------------------------------------

export interface ClockInfo {
  /** 战场时钟，如 "08:24" */
  clock: string;
  /** 拂晓 / 上午 / 正午 / 下午 / 黄昏 / 夜晚 */
  phase: string;
}

const DAY_START_MIN = 5 * 60;
const DAY_SPAN_MIN = 12 * 60;

function phaseForMinutes(minutes: number): string {
  if (minutes < 7 * 60) return '拂晓';
  if (minutes < 11 * 60) return '上午';
  if (minutes < 13 * 60) return '正午';
  if (minutes < 16 * 60) return '下午';
  if (minutes < 17 * 60) return '黄昏';
  return '夜晚';
}

/** 从已进行节点数 / 总节点数推算时钟。 */
export function clockAtProgress(node: number, totalNodes: number): ClockInfo {
  const progress = totalNodes > 0 ? Math.min(1, Math.max(0, node / totalNodes)) : 0;
  const totalMinutes = DAY_START_MIN + progress * DAY_SPAN_MIN;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = Math.floor(totalMinutes % 60);
  const clock = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  return { clock, phase: phaseForMinutes(totalMinutes) };
}

/** 按真实已进行时间（毫秒）/ 总时长推算时钟，用于 turn 模式。 */
export function clockAtElapsed(elapsedMs: number, durationMs: number): ClockInfo {
  const progress = durationMs > 0 ? Math.min(1, Math.max(0, elapsedMs / durationMs)) : 0;
  const totalMinutes = DAY_START_MIN + progress * DAY_SPAN_MIN;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = Math.floor(totalMinutes % 60);
  const clock = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  return { clock, phase: phaseForMinutes(totalMinutes) };
}

/** 读取当前状态对应的战场时钟。回合模式按回合进度；限时 turn 按真实剩余时间；auto 按节点进度。 */
export function getClock(state: GameState): ClockInfo {
  if (state.config.roundLimit > 0) {
    return clockAtProgress(state.node, state.config.roundLimit);
  }
  if (state.config.timing === 'turn') {
    const durationMs = state.config.durationSec * 1000;
    return clockAtElapsed(durationMs - state.remainingMs, durationMs);
  }
  return clockAtProgress(state.node, state.totalNodes);
}

// ---------------------------------------------------------------------------
// 确定性 PRNG（mulberry32），状态保存在 state.rngState
// ---------------------------------------------------------------------------

/** 推进一步 PRNG，返回 [0,1) 随机数，并原地更新 state.rngState。 */
export function nextRandom(state: GameState): number {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0;
  let t = state.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** 纯函数版 PRNG（用于不持有 state 的场合）。 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// 寻路 helper（八方向 BFS；返回不含起点、含终点的路径）
// ---------------------------------------------------------------------------

/**
 * 从 start 向 target 寻路（八方向）。
 * - blocked：不可进入的格子（敌方存活单位所在格）。
 * - 若 target 不可达（被占据/被围），走到可达的、距 target 最近的格子（尽量接近）。
 * - 返回路径（不含起点）。若起点已是最近格，返回 []。
 */
export function findPath(start: Coord, target: Coord, blocked: ReadonlySet<CellKey>): Coord[] {
  const startKey = coordToKey(start);
  const dist = new Map<CellKey, number>();
  const parent = new Map<CellKey, CellKey | null>();
  const queue: Coord[] = [start];
  dist.set(startKey, 0);
  parent.set(startKey, null);

  for (let head = 0; head < queue.length; head += 1) {
    const cur = queue[head];
    const curKey = coordToKey(cur);
    const curSteps = dist.get(curKey) ?? 0;
    // 邻居按“距目标更近优先”展开，路径更自然且确定。
    const nexts: Coord[] = [];
    for (const [dc, dr] of DIRS8) {
      const n = { col: cur.col + dc, row: cur.row + dr };
      if (!inBounds(n)) continue;
      const nk = coordToKey(n);
      if (nk === startKey) continue;
      if (blocked.has(nk)) continue;
      if (dist.has(nk)) continue;
      nexts.push(n);
    }
    nexts.sort((a, b) => {
      const da = chebyshev(a, target);
      const db = chebyshev(b, target);
      if (da !== db) return da - db;
      if (a.row !== b.row) return a.row - b.row;
      return a.col - b.col;
    });
    for (const n of nexts) {
      const nk = coordToKey(n);
      if (dist.has(nk)) continue;
      dist.set(nk, curSteps + 1);
      parent.set(nk, curKey);
      queue.push(n);
    }
  }

  // 选择终点：距 target 最近（target 本身可达时为 target），并列取步数少、格键小。
  let bestKey: CellKey = startKey;
  let bestDist = chebyshev(start, target);
  let bestSteps = 0;
  for (const [key, steps] of dist) {
    const c = keyToCoord(key);
    if (!c) continue;
    const d = chebyshev(c, target);
    if (
      d < bestDist ||
      (d === bestDist && steps < bestSteps) ||
      (d === bestDist && steps === bestSteps && key < bestKey)
    ) {
      bestKey = key;
      bestDist = d;
      bestSteps = steps;
    }
  }
  if (bestKey === startKey) return [];

  const rev: Coord[] = [];
  let curKey: CellKey | null = bestKey;
  while (curKey && curKey !== startKey) {
    const c = keyToCoord(curKey);
    if (!c) break;
    rev.push(c);
    curKey = parent.get(curKey) ?? null;
  }
  rev.reverse();
  return rev;
}
