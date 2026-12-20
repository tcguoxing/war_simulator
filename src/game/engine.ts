/**
 * 战争模拟器 · 引擎核心
 *
 * 负责：createGame、advanceNode、submitCommand / previewCommand（转交 orders）、
 * 移动、战斗、打散/收拢、侦察迷雾、战报、统计、胜负判定、AI 调度。
 *
 * 纯 TypeScript，无 DOM / React / Date.now / Math.random；随机数来自 state.rngState。
 * 所有推进均原地修改 state（Game.state 始终是同一个最新对象）。
 */
import type {
  CellKey,
  CombatEffect,
  CommandPreview,
  Coord,
  GameApi,
  GameConfig,
  GameOutcome,
  GameState,
  GhostContact,
  IntelKind,
  Order,
  OutcomeReason,
  Posture,
  ResolvedGameConfig,
  Side,
  SideObservation,
  SideSummary,
  Stats,
  Unit,
  UnitType,
} from './types';
import {
  allCellKeys,
  BASE_KEY,
  baseKeyOf,
  baseOf,
  BLUE_BACKYARD,
  BLUE_BACKYARD_KEYS,
  chebyshev,
  coordToKey,
  createInitialUnits,
  detectionRadius,
  enemyOf,
  estimateStrength,
  findPath as findPathSafe,
  formatNumber,
  getClock,
  INITIAL_COUNTS,
  INITIAL_STRENGTH,
  isValidCellKey,
  keyToCoord,
  nextRandom,
  NODE_MS,
  POSTURE_IN,
  POSTURE_OUT,
  RECOVERY_BY_POSTURE,
  RED_BACKYARD_KEYS,
  TURN_LIMIT_MS,
  UNIT_STATS,
  UNIT_TYPE_LABEL,
} from './scenario';
import { executeCommand, previewCommand } from './orders';
import { planAI } from './ai';
import type { SubmitResultWithAccepted } from './orders';

export { previewCommand };

/** 默认 seed（未提供 seed 时保证可复现）。 */
const DEFAULT_SEED = 0x5eed1234;

// ---------------------------------------------------------------------------
// 内部记忆（不进入 GameState 的公开字段）
// ---------------------------------------------------------------------------

interface SeenSnapshot {
  cell: Coord;
  strength: number;
  routed: boolean;
  type: UnitType;
}

interface EngineMemory {
  /** 各方上一节点目视到的敌军快照（用于生成 ghost 的最后位置/估计兵力）。 */
  lastSeen: Record<Side, Map<string, SeenSnapshot>>;
  /** 司令部告急：每 2 节点最多 1 条（全局冷却，避免多单位轮换刷屏）。 */
  lastCommanderWarnNode: number;
  /** 后花园警告：每 2 节点最多 1 条（全局冷却）。 */
  lastBackyardWarnNode: number;
  /** 时限提醒是否已发。 */
  timeReminderSent: boolean;
}

const memories = new WeakMap<GameState, EngineMemory>();

function createMemory(): EngineMemory {
  return {
    lastSeen: { blue: new Map(), red: new Map() },
    lastCommanderWarnNode: -999,
    lastBackyardWarnNode: -999,
    timeReminderSent: false,
  };
}

function getMemory(state: GameState): EngineMemory {
  let mem = memories.get(state);
  if (!mem) {
    mem = createMemory();
    memories.set(state, mem);
  }
  return mem;
}

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

function aliveOf(state: GameState, side: Side): Unit[] {
  const out: Unit[] = [];
  for (const id of state.unitIds) {
    const u = state.units[id];
    if (u && u.side === side && u.strength > 0) out.push(u);
  }
  return out;
}

function totalStrength(state: GameState, side: Side): number {
  let sum = 0;
  for (const id of state.unitIds) {
    const u = state.units[id];
    if (u && u.side === side && u.strength > 0) sum += u.strength;
  }
  return sum;
}

function aliveCount(state: GameState, side: Side): number {
  let n = 0;
  for (const id of state.unitIds) {
    const u = state.units[id];
    if (u && u.side === side && u.strength > 0) n += 1;
  }
  return n;
}

/** 某单位是否被观察方目视（按当前存活单位与姿态半径）。 */
function isVisibleTo(state: GameState, observer: Side, target: Unit): boolean {
  if (target.strength <= 0 || target.side === observer) return false;
  for (const id of state.unitIds) {
    const u = state.units[id];
    if (!u || u.side !== observer || u.strength <= 0) continue;
    if (chebyshev(u.cell, target.cell) <= detectionRadius(u)) return true;
  }
  return false;
}

/** 追加一条面向玩家的战场通报。 */
function pushIntel(state: GameState, kind: IntelKind, text: string, cell?: CellKey): void {
  const clock = getClock(state);
  state.intel.push({
    id: state.nextIntelId,
    node: state.node,
    clock: clock.clock,
    phase: clock.phase,
    kind,
    text,
    ...(cell !== undefined ? { cell } : {}),
  });
  state.nextIntelId += 1;
}

// ---------------------------------------------------------------------------
// 战报批次：每个节点先收集结构化事件，节点结束时聚合为少量条目（避免刷屏）
//   接触（新接触/脱离/再次接触）→ 1 条；己方到达/收拢 → 1 条；
//   战果（歼灭/打散）→ 1 条；警报（司令部/后花园）→ 1 条；其余系统/胜负各 1 条。
// ---------------------------------------------------------------------------

interface ArrivalEvent {
  unitId: string;
  kind: Posture;
  targetKey: CellKey | null;
  /** 是否撤/突围至基地（用于战报措辞） */
  base: boolean;
}

interface ContactEvent {
  kind: 'new' | 'lost' | 're';
  type: UnitType;
  routed: boolean;
  cell: Coord;
  est: number;
  sameCell?: boolean;
}

interface WarningEvent {
  kind: 'commander' | 'backyard';
  type: UnitType;
  routed: boolean;
  cell: Coord;
}

interface NodeIntelEvents {
  arrivals: ArrivalEvent[];
  rallies: Array<{ name: string; cell: CellKey }>;
  combat: {
    ownKilled: Array<{ name: string; cell: CellKey }>;
    ownRouted: Array<{ name: string; cell: CellKey }>;
    enemyKilled: Array<{ type: UnitType; cell: CellKey }>;
    enemyRouted: Array<{ type: UnitType; cell: CellKey }>;
  };
  contacts: ContactEvent[];
  warnings: WarningEvent[];
  systems: Array<{ kind: IntelKind; text: string }>;
  victory: { kind: IntelKind; text: string } | null;
}

let activeNodeEvents: NodeIntelEvents | null = null;

function newNodeEvents(): NodeIntelEvents {
  return {
    arrivals: [],
    rallies: [],
    combat: { ownKilled: [], ownRouted: [], enemyKilled: [], enemyRouted: [] },
    contacts: [],
    warnings: [],
    systems: [],
    victory: null,
  };
}

function addOwnKilled(state: GameState, unit: Unit): void {
  if (activeNodeEvents) {
    activeNodeEvents.combat.ownKilled.push({ name: unit.name, cell: coordToKey(unit.cell) });
  } else {
    pushIntel(state, 'enemy', `我方${unit.name}被歼灭。`, coordToKey(unit.cell));
  }
}

function addEnemyKilled(state: GameState, unit: Unit): void {
  if (activeNodeEvents) {
    activeNodeEvents.combat.enemyKilled.push({ type: unit.type, cell: coordToKey(unit.cell) });
  } else {
    pushIntel(
      state,
      'combat',
      `确认歼灭敌方${UNIT_TYPE_LABEL[unit.type]}（约 ${estimateStrength(unit.maxStrength)}）。`,
      coordToKey(unit.cell),
    );
  }
}

function addOwnRouted(state: GameState, unit: Unit): void {
  if (activeNodeEvents) {
    activeNodeEvents.combat.ownRouted.push({ name: unit.name, cell: coordToKey(unit.cell) });
  } else {
    pushIntel(state, 'warning', `我方${unit.name}被打散，正在后撤！`, coordToKey(unit.cell));
  }
}

function addEnemyRouted(state: GameState, unit: Unit): void {
  if (activeNodeEvents) {
    activeNodeEvents.combat.enemyRouted.push({ type: unit.type, cell: coordToKey(unit.cell) });
  } else {
    pushIntel(
      state,
      'combat',
      `敌方${UNIT_TYPE_LABEL[unit.type]}被打散，残部后撤。`,
      coordToKey(unit.cell),
    );
  }
}

function addRally(state: GameState, unit: Unit): void {
  if (activeNodeEvents) {
    activeNodeEvents.rallies.push({ name: unit.name, cell: coordToKey(unit.cell) });
  } else {
    pushIntel(state, 'friendly', `我方${unit.name}收拢完毕，恢复战力。`, coordToKey(unit.cell));
  }
}

function addVictory(state: GameState, kind: IntelKind, text: string): void {
  if (activeNodeEvents) activeNodeEvents.victory = { kind, text };
  else pushIntel(state, kind, text);
}

function addSystem(state: GameState, kind: IntelKind, text: string): void {
  if (activeNodeEvents) activeNodeEvents.systems.push({ kind, text });
  else pushIntel(state, kind, text);
}

/** 记录一次进入打散状态（不改动位置；取消订单；姿态 retreat）。 */
function enterRoutedState(unit: Unit): void {
  unit.state = 'routed';
  if (unit.order && unit.order.status === 'active') unit.order.status = 'cancelled';
  unit.posture = 'retreat';
}

/** 打散通报（蓝色必报；红色仅在被蓝方目视时通报，不泄露隐藏单位）。 */
function logRouted(state: GameState, unit: Unit): void {
  if (unit.side === 'blue') {
    addOwnRouted(state, unit);
  } else if (isVisibleTo(state, 'blue', unit)) {
    addEnemyRouted(state, unit);
  }
}

// ---- 战报聚合格式 ----

function cellSortValue(key: CellKey): number {
  const c = keyToCoord(key);
  if (!c) return 0;
  return c.col * 100 + c.row;
}

function sortCellKeys(keys: CellKey[]): CellKey[] {
  return Array.from(new Set(keys)).sort((a, b) => cellSortValue(a) - cellSortValue(b));
}

/** 把格键列表压缩为“H1–H6 一线”/“G3、G6”/“H1、H3、H5”形式。 */
function formatCellList(keys: CellKey[]): string {
  const sorted = sortCellKeys(keys);
  if (sorted.length === 0) return '';
  if (sorted.length === 1) return sorted[0];
  const coords = sorted.map((k) => keyToCoord(k) as Coord);
  const sameCol = coords.every((c) => c.col === coords[0].col);
  const sameRow = coords.every((c) => c.row === coords[0].row);
  if (sameCol && coords.length >= 3) {
    const rows = coords.map((c) => c.row).sort((a, b) => a - b);
    const consecutive = rows.every((r, i) => i === 0 || r === rows[i - 1] + 1);
    if (consecutive) return `${sorted[0]}–${sorted[sorted.length - 1]} 一线`;
  }
  if (sameRow && coords.length >= 3) {
    const cols = coords.map((c) => c.col).sort((a, b) => a - b);
    const consecutive = cols.every((c, i) => i === 0 || c === cols[i - 1] + 1);
    if (consecutive) {
      const first = coordToKey({ col: cols[0], row: coords[0].row });
      const last = coordToKey({ col: cols[cols.length - 1], row: coords[0].row });
      return `${first}–${last} 一线`;
    }
  }
  if (sorted.length <= 4) return sorted.join('、');
  return `${sorted.slice(0, 3).join('、')}等 ${sorted.length} 处`;
}

const TYPE_ORDER: UnitType[] = ['commander', 'division', 'regiment', 'battalion', 'platoon'];

interface UnitTypeSummaryInput {
  type: UnitType;
  routed: boolean;
  cell: Coord;
  est?: number;
}

/** 按“打散/类型”聚合为 `排×8（H1–H6 一线）、营部×2（G3、G6）`，数量多的排前。 */
function summarizeByType(items: UnitTypeSummaryInput[]): { text: string; est: number } {
  const groups = new Map<
    string,
    { type: UnitType; routed: boolean; cells: CellKey[]; count: number; est: number }
  >();
  for (const it of items) {
    const k = `${it.routed ? 'r' : 'n'}|${it.type}`;
    let g = groups.get(k);
    if (!g) {
      g = { type: it.type, routed: it.routed, cells: [], count: 0, est: 0 };
      groups.set(k, g);
    }
    g.cells.push(coordToKey(it.cell));
    g.count += 1;
    g.est += it.est ?? 0;
  }
  const arr = Array.from(groups.values()).sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (a.routed !== b.routed) return a.routed ? 1 : -1;
    return TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type);
  });
  const text = arr
    .map(
      (g) =>
        `${g.routed ? '打散' : ''}${UNIT_TYPE_LABEL[g.type]}×${g.count}（${formatCellList(g.cells)}）`,
    )
    .join('、');
  const est = arr.reduce((s, g) => s + g.est, 0);
  return { text, est };
}

interface BuiltIntel {
  kind: IntelKind;
  text: string;
  cell?: CellKey;
}

function buildContactEntry(events: ContactEvent[]): BuiltIntel | null {
  if (events.length === 0) return null;
  if (events.length === 1) {
    const e = events[0];
    const key = coordToKey(e.cell);
    const label = UNIT_TYPE_LABEL[e.type];
    const rp = e.routed ? '打散' : '';
    if (e.kind === 'new') {
      return {
        kind: 'intel',
        cell: key,
        text: e.routed
          ? `${key}区发现敌方打散${label}，残部约 ${e.est}。`
          : `${key}区发现敌方${label}，兵力约 ${e.est}。`,
      };
    }
    if (e.kind === 'lost') {
      return { kind: 'intel', cell: key, text: `${key}区敌${rp}${label}脱离接触，已标记最后位置。` };
    }
    if (e.sameCell) {
      return { kind: 'intel', cell: key, text: `${key}区重新确认敌${rp}${label}。` };
    }
    return { kind: 'intel', cell: key, text: `${key}区再次发现敌${rp}${label}（约 ${e.est}）。` };
  }
  const news = events.filter((e) => e.kind === 'new');
  const losts = events.filter((e) => e.kind === 'lost');
  const res = events.filter((e) => e.kind === 're');
  const parts: string[] = [];
  if (news.length > 0) {
    const s = summarizeByType(news);
    parts.push(`发现敌方${s.text}，估计兵力约 ${formatNumber(s.est)}`);
  }
  if (res.length > 0) {
    const s = summarizeByType(res);
    parts.push(`再次发现敌方${s.text}，估计兵力约 ${formatNumber(s.est)}`);
  }
  if (losts.length > 0) {
    const s = summarizeByType(losts);
    parts.push(`敌方${s.text}脱离接触，已标记最后位置`);
  }
  return { kind: 'intel', text: `${parts.join('；')}。` };
}

function buildFriendlyEntry(
  state: GameState,
  arrivals: ArrivalEvent[],
  rallies: Array<{ name: string; cell: CellKey }>,
): BuiltIntel | null {
  if (arrivals.length === 0 && rallies.length === 0) return null;
  if (arrivals.length === 1 && rallies.length === 0) {
    const ev = arrivals[0];
    const u = state.units[ev.unitId];
    if (u) {
      const name = u.name;
      const key = ev.targetKey;
      let text: string;
      switch (ev.kind) {
        case 'attack':
          text = `我方${name}抵达${key}区，转入防守。`;
          break;
        case 'move':
          text = `我方${name}抵达${key}区。`;
          break;
        case 'defend':
          text = key ? `我方${name}抵达${key}区，就地防守。` : `我方${name}就地防守。`;
          break;
        case 'hold':
          text = key ? `我方${name}抵达${key}区，原地待命。` : `我方${name}原地待命。`;
          break;
        case 'recon':
          text = `我方${name}抵达${key}区，展开侦察。`;
          break;
        case 'retreat':
          text = ev.base || !key ? `我方${name}撤至基地。` : `我方${name}撤至${key}区。`;
          break;
        case 'breakout':
          text = ev.base || !key ? `我方${name}突围至基地。` : `我方${name}突围至${key}区。`;
          break;
        default:
          text = `我方${name}抵达${key ?? ''}区。`;
      }
      return { kind: 'friendly', text, cell: key ?? undefined };
    }
  }
  if (arrivals.length === 0 && rallies.length === 1) {
    return {
      kind: 'friendly',
      text: `我方${rallies[0].name}收拢完毕，恢复战力。`,
      cell: rallies[0].cell,
    };
  }
  interface ArrGroup {
    kind: Posture;
    targetKey: CellKey | null;
    base: boolean;
    names: string[];
  }
  const groups = new Map<string, ArrGroup>();
  for (const ev of arrivals) {
    const u = state.units[ev.unitId];
    if (!u || u.side !== 'blue') continue;
    const k = `${ev.kind}|${ev.targetKey ?? ''}|${ev.base ? 'b' : ''}`;
    let g = groups.get(k);
    if (!g) {
      g = { kind: ev.kind, targetKey: ev.targetKey, base: ev.base, names: [] };
      groups.set(k, g);
    }
    g.names.push(u.name);
  }
  const parts: string[] = [];
  for (const g of groups.values()) {
    const n = g.names.length;
    const key = g.targetKey;
    const who = n === 1 ? g.names[0] : `${n} 支部队`;
    let phrase: string;
    switch (g.kind) {
      case 'attack':
      case 'move':
      case 'recon':
        phrase = key ? `抵达${key}区` : '就位';
        break;
      case 'defend':
        phrase = key ? `抵达${key}区` : '就地防守';
        break;
      case 'hold':
        phrase = key ? `抵达${key}区` : '原地待命';
        break;
      case 'retreat':
        phrase = g.base || !key ? '撤至基地' : `撤至${key}区`;
        break;
      case 'breakout':
        phrase = g.base || !key ? '突围至基地' : `突围至${key}区`;
        break;
      default:
        phrase = key ? `抵达${key}区` : '就位';
    }
    parts.push(`${who}${phrase}`);
  }
  if (rallies.length === 1) parts.push(`${rallies[0].name}收拢完毕，恢复战力`);
  else if (rallies.length > 1) parts.push(`${rallies.length} 支部队收拢完毕`);
  if (parts.length === 0) return null;
  const prefix = arrivals.length > 0 ? '我方就位：' : '我方';
  return { kind: 'friendly', text: `${prefix}${parts.join('；')}。` };
}

function buildCombatEntry(combat: NodeIntelEvents['combat']): BuiltIntel | null {
  const total =
    combat.ownKilled.length +
    combat.enemyKilled.length +
    combat.ownRouted.length +
    combat.enemyRouted.length;
  if (total === 0) return null;

  const estimateOfType = (t: UnitType, n: number): number =>
    estimateStrength(UNIT_STATS[t].maxStrength * n);

  const killSummary = (types: UnitType[]): string => {
    const counts = new Map<UnitType, number>();
    for (const t of types) counts.set(t, (counts.get(t) ?? 0) + 1);
    const arr = Array.from(counts.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return TYPE_ORDER.indexOf(a[0]) - TYPE_ORDER.indexOf(b[0]);
    });
    return arr
      .map(([t, n]) => `${UNIT_TYPE_LABEL[t]}×${n}（约 ${estimateOfType(t, n)}）`)
      .join('、');
  };
  const typeSummary = (types: UnitType[]): string => {
    const counts = new Map<UnitType, number>();
    for (const t of types) counts.set(t, (counts.get(t) ?? 0) + 1);
    const arr = Array.from(counts.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return TYPE_ORDER.indexOf(a[0]) - TYPE_ORDER.indexOf(b[0]);
    });
    return arr.map(([t, n]) => `${UNIT_TYPE_LABEL[t]}×${n}`).join('、');
  };

  if (total === 1) {
    if (combat.ownKilled.length === 1) {
      const e = combat.ownKilled[0];
      return { kind: 'enemy', text: `我方${e.name}被歼灭。`, cell: e.cell };
    }
    if (combat.enemyKilled.length === 1) {
      const e = combat.enemyKilled[0];
      return {
        kind: 'combat',
        text: `确认歼灭敌方${UNIT_TYPE_LABEL[e.type]}（约 ${estimateOfType(e.type, 1)}）。`,
        cell: e.cell,
      };
    }
    if (combat.ownRouted.length === 1) {
      const e = combat.ownRouted[0];
      return { kind: 'warning', text: `我方${e.name}被打散，正在后撤！`, cell: e.cell };
    }
    const e = combat.enemyRouted[0];
    return {
      kind: 'combat',
      text: `敌方${UNIT_TYPE_LABEL[e.type]}被打散，残部后撤。`,
      cell: e.cell,
    };
  }

  const parts: string[] = [];
  if (combat.enemyKilled.length > 0) {
    parts.push(`确认歼灭敌方${killSummary(combat.enemyKilled.map((e) => e.type))}`);
  }
  if (combat.enemyRouted.length > 0) {
    parts.push(`敌方${typeSummary(combat.enemyRouted.map((e) => e.type))}被打散，残部后撤`);
  }
  if (combat.ownKilled.length > 0) {
    parts.push(`我方${combat.ownKilled.map((e) => e.name).join('、')}被歼灭`);
  }
  if (combat.ownRouted.length > 0) {
    parts.push(`我方${combat.ownRouted.map((e) => e.name).join('、')}被打散，正在后撤`);
  }
  const kind: IntelKind =
    combat.ownKilled.length > 0 ? 'enemy' : combat.ownRouted.length > 0 ? 'warning' : 'combat';
  return { kind, text: `${parts.join('；')}。` };
}

function buildWarningEntry(state: GameState, warnings: WarningEvent[]): BuiltIntel | null {
  if (warnings.length === 0) return null;
  const cmd = warnings.find((w) => w.kind === 'commander');
  const yard = warnings.find((w) => w.kind === 'backyard');
  const lbl = (w: WarningEvent): string =>
    `敌${w.routed ? '打散' : ''}${UNIT_TYPE_LABEL[w.type]}`;
  if (cmd && yard) {
    // 司令部就在后花园内：两种告警合并为一条，避免重复与刷屏
    return {
      kind: 'warning',
      text: `司令部告急：${lbl(yard)}已逼近后花园（${coordToKey(yard.cell)}区）！`,
      cell: coordToKey(yard.cell),
    };
  }
  if (cmd) {
    const t = state.config.backyard
      ? `司令部告急：${lbl(cmd)}逼近后花园！`
      : `司令部告急：${lbl(cmd)}逼近司令官！`;
    return { kind: 'warning', text: t, cell: coordToKey(cmd.cell) };
  }
  const y = yard as WarningEvent;
  return {
    kind: 'warning',
    text: `警告：${lbl(y)}逼近后花园（${coordToKey(y.cell)}区）！`,
    cell: coordToKey(y.cell),
  };
}

/** 把一个节点收集到的结构化事件聚合写入 state.intel。 */
function flushNodeIntel(state: GameState): void {
  const ev = activeNodeEvents;
  if (!ev) return;
  // 1) 接触（新接触 / 再次接触 / 脱离接触）→ 1 条
  const contact = buildContactEntry(ev.contacts);
  if (contact) pushIntel(state, contact.kind, contact.text, contact.cell);
  // 2) 己方到达 / 收拢 → 1 条
  const friendly = buildFriendlyEntry(state, ev.arrivals, ev.rallies);
  if (friendly) pushIntel(state, friendly.kind, friendly.text, friendly.cell);
  // 3) 战果（歼灭 / 打散）→ 1 条
  const combat = buildCombatEntry(ev.combat);
  if (combat) pushIntel(state, combat.kind, combat.text, combat.cell);
  // 4) 警报（司令部告急 / 后花园警告）→ 1 条
  const warning = buildWarningEntry(state, ev.warnings);
  if (warning) pushIntel(state, warning.kind, warning.text, warning.cell);
  // 5) 其他系统消息（时限提醒）
  for (const s of ev.systems) pushIntel(state, s.kind, s.text);
  // 6) 胜负
  if (ev.victory) pushIntel(state, ev.victory.kind, ev.victory.text);
}

// ---------------------------------------------------------------------------
// 统计
// ---------------------------------------------------------------------------

function emptyByType(): Record<UnitType, number> {
  return { commander: 0, division: 0, regiment: 0, battalion: 0, platoon: 0 };
}

function summarizeSide(state: GameState, side: Side): SideSummary {
  let remaining = 0;
  let aliveUnits = 0;
  let routedUnits = 0;
  const aliveByType = emptyByType();
  const routedByType = emptyByType();
  for (const id of state.unitIds) {
    const u = state.units[id];
    if (!u || u.side !== side || u.strength <= 0) continue;
    remaining += u.strength;
    aliveUnits += 1;
    aliveByType[u.type] += 1;
    if (u.state === 'routed') {
      routedUnits += 1;
      routedByType[u.type] += 1;
    }
  }
  const lostByType = emptyByType();
  for (const t of Object.keys(INITIAL_COUNTS) as UnitType[]) {
    lostByType[t] = Math.max(0, INITIAL_COUNTS[t] - aliveByType[t]);
  }
  const enemy = enemyOf(side);
  let enemyRemaining = 0;
  for (const id of state.unitIds) {
    const u = state.units[id];
    if (u && u.side === enemy && u.strength > 0) enemyRemaining += u.strength;
  }
  return {
    initialStrength: INITIAL_STRENGTH,
    remainingStrength: remaining,
    lostStrength: INITIAL_STRENGTH - remaining,
    killedStrength: INITIAL_STRENGTH - enemyRemaining,
    aliveUnits,
    aliveByType,
    lostByType,
    routedUnits,
    routedByType,
  };
}

/** 重新计算双方统计（初始与每个节点结束时调用）。 */
export function computeStats(state: GameState): Stats {
  return { blue: summarizeSide(state, 'blue'), red: summarizeSide(state, 'red') };
}

// ---------------------------------------------------------------------------
// 胜负
// ---------------------------------------------------------------------------

const WINNER_TITLE: Record<'blue' | 'red' | 'draw', string> = {
  blue: '胜利',
  red: '战败',
  draw: '平局',
};

function finishGame(state: GameState, winner: Side | 'draw', reason: OutcomeReason, detail: string): void {
  const outcome: GameOutcome = {
    winner,
    reason,
    node: state.node,
    title: WINNER_TITLE[winner],
    detail,
  };
  state.ended = true;
  state.outcome = outcome;
  state.stats = computeStats(state);
  if (winner === 'blue') addVictory(state, 'success', '战斗结束：我方胜利。');
  else if (winner === 'red') addVictory(state, 'enemy', '战斗结束：我方战败。');
  else addVictory(state, 'warning', '战斗结束：双方战平。');
}

/** 后花园判定（移动结束后、交战前；立刻结束）。 */
function checkBackyard(state: GameState): boolean {
  if (!state.config.backyard) return false;
  let blueInRed = false;
  let redInBlue = false;
  for (const id of state.unitIds) {
    const u = state.units[id];
    if (!u || u.strength <= 0) continue;
    const key = coordToKey(u.cell);
    if (u.side === 'blue' && RED_BACKYARD_KEYS.has(key)) blueInRed = true;
    if (u.side === 'red' && BLUE_BACKYARD_KEYS.has(key)) redInBlue = true;
  }
  if (!blueInRed && !redInBlue) return false;

  if (redInBlue && !blueInRed) {
    finishGame(state, 'red', 'backyard', '敌先头部队进入后花园，防线失守。');
    return true;
  }
  if (blueInRed && !redInBlue) {
    finishGame(state, 'blue', 'backyard', '我方部队突入敌方后花园。');
    return true;
  }
  // 双方同节点进入：比较剩余总兵力
  const b = totalStrength(state, 'blue');
  const r = totalStrength(state, 'red');
  if (b > r) {
    finishGame(
      state,
      'blue',
      'backyard',
      `双方同时突入对方后花园，我方剩余兵力 ${formatNumber(b)} 占优，判定胜利。`,
    );
  } else if (r > b) {
    finishGame(
      state,
      'red',
      'backyard',
      `双方同时突入对方后花园，敌方剩余兵力 ${formatNumber(r)} 占优，判定战败。`,
    );
  } else {
    finishGame(
      state,
      'draw',
      'backyard',
      `双方同时突入对方后花园，剩余兵力均为 ${formatNumber(b)}，判定平局。`,
    );
  }
  return true;
}

/** 胜负判定（后花园已在此之前检查）：指挥官 → 兵力 → 回合上限 → 时限。 */
function checkVictory(state: GameState, node: number): boolean {
  const blueCmd = state.units['blue-cmd'];
  const redCmd = state.units['red-cmd'];
  const blueCmdDead = !blueCmd || blueCmd.strength <= 0;
  const redCmdDead = !redCmd || redCmd.strength <= 0;

  // 1) 指挥官
  if (blueCmdDead || redCmdDead) {
    if (blueCmdDead && redCmdDead) {
      finishGame(state, 'draw', 'commander', '双方司令官同节点阵亡，指挥体系同时崩溃。');
    } else if (blueCmdDead) {
      finishGame(state, 'red', 'commander', '我方司令官阵亡，指挥体系崩溃。');
    } else {
      finishGame(state, 'blue', 'commander', '敌方司令官被歼灭，敌军指挥崩溃。');
    }
    return true;
  }

  // 2) 兵力（按契约顺序排在指挥官之后；作为防御性分支保留）
  const blueTotal = totalStrength(state, 'blue');
  const redTotal = totalStrength(state, 'red');
  if (blueTotal <= 0 || redTotal <= 0) {
    if (blueTotal <= 0 && redTotal <= 0) {
      finishGame(state, 'draw', 'force', '双方兵力同时归零，两线全面崩溃。');
    } else if (redTotal <= 0) {
      finishGame(state, 'blue', 'force', '敌方兵力归零，战线全面崩溃。');
    } else {
      finishGame(state, 'red', 'force', '我方兵力归零。');
    }
    return true;
  }

  // 3) 回合上限（双方各 N 招）：达到上限立即按剩余兵力/存活单位数结算，不再看整局时限
  if (state.config.roundLimit > 0) {
    if (node >= state.config.roundLimit) return finishByRounds(state, node);
    return false;
  }

  // 4) 时限：auto 按节点数；turn 按真实剩余时间（UI 在倒计时归零时调用 endByTime）
  const timeUp = state.config.timing === 'turn' ? state.remainingMs <= 0 : node >= state.totalNodes;
  if (timeUp) return finishByTime(state, node);
  return false;
}

/**
 * 供 UI（turn 模式）在整体倒计时归零时立即结算时限胜负，不再推进回合。
 * 返回是否已结束；已结束的对局不会重复结算。
 */
export function endByTime(state: GameState): boolean {
  if (state.ended) return false;
  state.remainingMs = 0;
  state.elapsedMs = Math.max(state.elapsedMs, state.config.durationSec * 1000);
  state.stats = computeStats(state);
  return finishByTime(state, state.node);
}

/** 时限判定：比较剩余总兵力 → 存活单位数 → 平局。 */
function finishByTime(state: GameState, _node: number): boolean {
  const blueTotal = totalStrength(state, 'blue');
  const redTotal = totalStrength(state, 'red');
  const bAlive = aliveCount(state, 'blue');
  const rAlive = aliveCount(state, 'red');
  if (blueTotal > redTotal) {
    finishGame(
      state,
      'blue',
      'time',
      `时限已到：我方剩余 ${formatNumber(blueTotal)}，敌方剩余 ${formatNumber(redTotal)}，以剩余兵力判定。`,
    );
  } else if (redTotal > blueTotal) {
    finishGame(
      state,
      'red',
      'time',
      `时限已到：我方剩余 ${formatNumber(blueTotal)}，敌方剩余 ${formatNumber(redTotal)}，以剩余兵力判定。`,
    );
  } else if (bAlive > rAlive) {
    finishGame(
      state,
      'blue',
      'time',
      `时限已到：双方剩余兵力均为 ${formatNumber(blueTotal)}，我方存活 ${bAlive} 个单位、敌方存活 ${rAlive} 个，以存活单位数判定。`,
    );
  } else if (rAlive > bAlive) {
    finishGame(
      state,
      'red',
      'time',
      `时限已到：双方剩余兵力均为 ${formatNumber(blueTotal)}，我方存活 ${bAlive} 个单位、敌方存活 ${rAlive} 个，以存活单位数判定。`,
    );
  } else {
    finishGame(
      state,
      'draw',
      'time',
      `时限已到：双方剩余兵力均为 ${formatNumber(blueTotal)}，存活单位数均为 ${bAlive}，判定平局。`,
    );
  }
  return true;
}

/** 回合数判定（双方各 N 招已毕）：比较剩余总兵力 → 存活单位数 → 平局。 */
function finishByRounds(state: GameState, _node: number): boolean {
  const limit = state.config.roundLimit;
  const blueTotal = totalStrength(state, 'blue');
  const redTotal = totalStrength(state, 'red');
  const bAlive = aliveCount(state, 'blue');
  const rAlive = aliveCount(state, 'red');
  const lead = `回合数已尽（双方各 ${limit} 招）`;
  if (blueTotal > redTotal) {
    finishGame(
      state,
      'blue',
      'rounds',
      `${lead}：我方剩余 ${formatNumber(blueTotal)}，敌方剩余 ${formatNumber(redTotal)}，以剩余兵力判定。`,
    );
  } else if (redTotal > blueTotal) {
    finishGame(
      state,
      'red',
      'rounds',
      `${lead}：我方剩余 ${formatNumber(blueTotal)}，敌方剩余 ${formatNumber(redTotal)}，以剩余兵力判定。`,
    );
  } else if (bAlive > rAlive) {
    finishGame(
      state,
      'blue',
      'rounds',
      `${lead}：双方剩余兵力均为 ${formatNumber(blueTotal)}，我方存活 ${bAlive} 个单位、敌方存活 ${rAlive} 个，以存活单位数判定。`,
    );
  } else if (rAlive > bAlive) {
    finishGame(
      state,
      'red',
      'rounds',
      `${lead}：双方剩余兵力均为 ${formatNumber(blueTotal)}，我方存活 ${bAlive} 个单位、敌方存活 ${rAlive} 个，以存活单位数判定。`,
    );
  } else {
    finishGame(
      state,
      'draw',
      'rounds',
      `${lead}：双方剩余兵力均为 ${formatNumber(blueTotal)}，存活单位数均为 ${bAlive}，判定平局。`,
    );
  }
  return true;
}

// ---------------------------------------------------------------------------
// 移动阶段
// ---------------------------------------------------------------------------

interface MovementSnapshot {
  positions: Record<Side, Coord[]>;
  blocked: Record<Side, Set<CellKey>>;
}

interface MovePlan {
  steps: Coord[];
  arrived: boolean;
  adjacentAtEnd: boolean;
}

const EMPTY_PLAN: MovePlan = { steps: [], arrived: false, adjacentAtEnd: false };

function takeMovementSnapshot(state: GameState): MovementSnapshot {
  const positions: Record<Side, Coord[]> = { blue: [], red: [] };
  for (const id of state.unitIds) {
    const u = state.units[id];
    if (u && u.strength > 0) positions[u.side].push({ col: u.cell.col, row: u.cell.row });
  }
  const blocked: Record<Side, Set<CellKey>> = {
    blue: new Set(positions.red.map(coordToKey)),
    red: new Set(positions.blue.map(coordToKey)),
  };
  return { positions, blocked };
}

function enemyPositionsFor(snap: MovementSnapshot, side: Side): Coord[] {
  return side === 'blue' ? snap.positions.red : snap.positions.blue;
}

function hasEnemyWithin(enemyPositions: Coord[], cell: Coord, dist: number): boolean {
  for (const e of enemyPositions) {
    if (chebyshev(e, cell) <= dist) return true;
  }
  return false;
}

function followPath(
  unit: Unit,
  path: Coord[],
  speed: number,
  target: Coord,
  enemyPositions: Coord[],
  stopOnContact: boolean,
): MovePlan {
  const steps: Coord[] = [];
  if (path.length === 0) {
    return {
      steps,
      arrived: unit.cell.col === target.col && unit.cell.row === target.row,
      adjacentAtEnd: hasEnemyWithin(enemyPositions, unit.cell, 1),
    };
  }
  let cur: Coord = unit.cell;
  let arrived = false;
  for (let i = 0; i < path.length && steps.length < speed; i += 1) {
    cur = path[i];
    steps.push(cur);
    if (cur.col === target.col && cur.row === target.row) {
      arrived = true;
      break;
    }
    if (stopOnContact && hasEnemyWithin(enemyPositions, cur, 1)) break;
  }
  return {
    steps,
    arrived,
    adjacentAtEnd: hasEnemyWithin(enemyPositions, cur, 1),
  };
}

function planMovement(unit: Unit, snap: MovementSnapshot): MovePlan {
  const enemyPositions = enemyPositionsFor(snap, unit.side);
  const blocked = snap.blocked[unit.side];
  const order: Order | null = unit.order;

  // 打散单位：rally 原地；否则自动向己方基地后撤（可脱离接触，不因触敌停下）
  if (unit.state === 'routed') {
    if (order && order.status === 'active' && order.kind === 'rally') return EMPTY_PLAN;
    const base = baseOf(unit.side);
    if (unit.cell.col === base.col && unit.cell.row === base.row) return EMPTY_PLAN;
    const path = findPathSafe(unit.cell, base, blocked);
    return followPath(unit, path, unit.speed, base, enemyPositions, false);
  }

  if (!order || order.status !== 'active') return EMPTY_PLAN;
  const kind = order.kind;
  if (kind === 'rally') return EMPTY_PLAN;
  // 无目标防守 / 待命：原地（完成判定在移动后处理）
  if (!order.target) return EMPTY_PLAN;

  const target = order.target;
  const adjacentAtStart = hasEnemyWithin(enemyPositions, unit.cell, 1);
  // 接敌时除撤退/突围外不移动，原地接战
  if (kind !== 'retreat' && kind !== 'breakout' && adjacentAtStart) {
    return { steps: [], arrived: false, adjacentAtEnd: true };
  }

  const speed = unit.speed + (order.forced ? 1 : 0) + (kind === 'breakout' ? 1 : 0);
  const path = findPathSafe(unit.cell, target, blocked);
  const stopOnContact = kind !== 'retreat' && kind !== 'breakout';
  return followPath(unit, path, speed, target, enemyPositions, stopOnContact);
}

function processMovementResult(
  state: GameState,
  unit: Unit,
  plan: MovePlan,
  arrivals: ArrivalEvent[],
  routedInMovement: Set<string>,
): void {
  if (!unit || unit.strength <= 0) return;
  const order = unit.order;
  const active = !!order && order.status === 'active';
  const moved = plan.steps.length > 0;

  // 打散单位
  if (unit.state === 'routed') {
    if (!(active && order && order.kind === 'rally')) {
      if (active && order) order.status = 'cancelled';
      unit.posture = 'retreat';
    }
    unit.fatigue = Math.max(0, unit.fatigue - 1);
    return;
  }

  if (active && order) {
    const kind = order.kind;
    if (kind === 'rally') {
      // 收拢在恢复阶段结算
    } else if ((kind === 'defend' || kind === 'hold') && !order.target) {
      // 无目标：原地就位，订单完成
      order.status = 'completed';
      if (unit.side === 'blue') {
        arrivals.push({ unitId: unit.id, kind, targetKey: null, base: false });
      }
    } else {
      // 突围：每个移动节点额外损失组织度 6
      if (kind === 'breakout' && moved) {
        unit.org = Math.max(0, unit.org - 6);
        if (unit.org <= 0) {
          enterRoutedState(unit);
          routedInMovement.add(unit.id);
          logRouted(state, unit);
        }
      }
      if (order.status === 'active') {
        let complete = false;
        if (kind === 'attack') complete = plan.arrived && !plan.adjacentAtEnd;
        else if (
          kind === 'move' ||
          kind === 'defend' ||
          kind === 'hold' ||
          kind === 'recon' ||
          kind === 'retreat' ||
          kind === 'breakout'
        ) {
          complete = plan.arrived;
        }
        if (complete) {
          order.status = 'completed';
          if (kind === 'attack') unit.posture = 'defend';
          else if (kind === 'move' || kind === 'retreat' || kind === 'breakout') unit.posture = 'hold';
          else if (kind === 'defend') unit.posture = 'defend';
          else if (kind === 'hold') unit.posture = 'hold';
          else if (kind === 'recon') unit.posture = 'recon';
          if (unit.side === 'blue') {
            const targetKey = order.targetKey;
            arrivals.push({
              unitId: unit.id,
              kind,
              targetKey,
              base:
                (kind === 'retreat' || kind === 'breakout') &&
                targetKey !== null &&
                targetKey === baseKeyOf('blue'),
            });
          }
        }
      }
    }
  }

  // 强行军疲劳：本节点发生强行军移动 → fatigue=2；否则 fatigue-1
  const forcedMove = active && !!order && order.forced && moved;
  if (forcedMove) unit.fatigue = 2;
  else unit.fatigue = Math.max(0, unit.fatigue - 1);
}

// ---------------------------------------------------------------------------
// 交战阶段
// ---------------------------------------------------------------------------

interface CombatUnitSnapshot {
  id: string;
  side: Side;
  cell: Coord;
  strength: number;
  org: number;
  posture: Posture;
  fatigue: number;
  routed: boolean;
  attackFactor: number;
  maxStrength: number;
  parentId: string | null;
  orderActiveKind: Posture | null;
  orderTargetKey: CellKey | null;
}

interface AttackRecord {
  targetId: string;
  casualties: number;
  orgLoss: number;
}

interface CombatResult {
  effects: CombatEffect[];
  newlyRouted: Set<string>;
}

function runCombat(state: GameState): CombatResult {
  const alive: Unit[] = [];
  for (const id of state.unitIds) {
    const u = state.units[id];
    if (u && u.strength > 0) alive.push(u);
  }
  const snap = new Map<string, CombatUnitSnapshot>();
  for (const u of alive) {
    const active = u.order && u.order.status === 'active' ? u.order : null;
    snap.set(u.id, {
      id: u.id,
      side: u.side,
      cell: { col: u.cell.col, row: u.cell.row },
      strength: u.strength,
      org: u.org,
      posture: u.posture,
      fatigue: u.fatigue,
      routed: u.state === 'routed',
      attackFactor: u.attackFactor,
      maxStrength: u.maxStrength,
      parentId: u.parentId,
      orderActiveKind: active ? active.kind : null,
      orderTargetKey: active ? active.targetKey : null,
    });
  }
  const blueAlive = alive.filter((u) => u.side === 'blue');
  const redAlive = alive.filter((u) => u.side === 'red');

  const attacks: AttackRecord[] = [];
  for (const u of alive) {
    const self = snap.get(u.id);
    if (!self) continue;
    const enemyUnits = u.side === 'blue' ? redAlive : blueAlive;
    const candidates: CombatUnitSnapshot[] = [];
    for (const e of enemyUnits) {
      if (chebyshev(e.cell, self.cell) <= 1) {
        const es = snap.get(e.id);
        if (es) candidates.push(es);
      }
    }
    if (candidates.length === 0) continue;

    let pool = candidates;
    // 进攻订单：优先攻击目标格上的敌人
    if (self.orderActiveKind === 'attack' && self.orderTargetKey) {
      const atTarget = candidates.filter((c) => coordToKey(c.cell) === self.orderTargetKey);
      if (atTarget.length > 0) pool = atTarget;
    }
    // 威胁最高者；平局取 id 字典序小者
    let target = pool[0];
    let bestThreat = target.strength * target.attackFactor * POSTURE_OUT[target.posture];
    for (let i = 1; i < pool.length; i += 1) {
      const c = pool[i];
      const threat = c.strength * c.attackFactor * POSTURE_OUT[c.posture];
      if (threat > bestThreat || (threat === bestThreat && c.id < target.id)) {
        target = c;
        bestThreat = threat;
      }
    }

    // 攻击力
    const orgFactor = 0.45 + 0.55 * (self.org / 100);
    const fatigueFactor = self.fatigue > 0 ? 0.65 : 1;
    const chainFactor =
      self.parentId === null ? 1.0 : snap.has(self.parentId) ? 1.1 : 0.85;
    const rngFactor = 0.88 + 0.24 * nextRandom(state);
    const power =
      self.strength *
      self.attackFactor *
      POSTURE_OUT[self.posture] *
      orgFactor *
      fatigueFactor *
      chainFactor *
      rngFactor;

    // 目标易伤
    const targetChainAlive = target.parentId === null ? true : snap.has(target.parentId);
    const mitigation =
      POSTURE_IN[target.posture] *
      (target.fatigue > 0 ? 0.65 : 1) *
      (targetChainAlive ? 1 : 1.15) *
      (target.routed ? 1.15 : 1);

    const casualties = Math.max(1, Math.round(power * 0.11 * mitigation));
    const orgLoss = Math.round((4 + 42 * (casualties / Math.max(40, target.maxStrength))) * 10) / 10;
    attacks.push({ targetId: target.id, casualties, orgLoss });
  }

  // 聚合伤害（同时结算）
  const agg = new Map<string, { casualties: number; orgLoss: number }>();
  for (const a of attacks) {
    const cur = agg.get(a.targetId);
    if (cur) {
      cur.casualties += a.casualties;
      cur.orgLoss += a.orgLoss;
    } else {
      agg.set(a.targetId, { casualties: a.casualties, orgLoss: a.orgLoss });
    }
  }

  const effects: CombatEffect[] = [];
  const effectByKey = new Map<string, CombatEffect>();
  const newlyRouted: string[] = [];
  const dead: string[] = [];

  for (const id of state.unitIds) {
    const a = agg.get(id);
    if (!a) continue;
    const u = state.units[id];
    if (!u || u.strength <= 0) continue;
    const before = u.strength;
    u.strength = Math.max(0, u.strength - a.casualties);
    u.org = Math.max(0, Math.round((u.org - a.orgLoss) * 10) / 10);
    const actual = before - u.strength;
    if (actual > 0) {
      const cellKey = coordToKey(u.cell);
      const key = `${cellKey}|${u.side}`;
      let ef = effectByKey.get(key);
      if (!ef) {
        ef = { cell: cellKey, side: u.side, casualties: 0, targetIds: [] };
        effectByKey.set(key, ef);
        effects.push(ef);
      }
      ef.casualties += actual;
      ef.targetIds.push(id);
    }
    if (u.strength <= 0) {
      if (u.order && u.order.status === 'active') u.order.status = 'cancelled';
      dead.push(id);
    } else if (u.state === 'normal' && (u.org <= 0 || u.strength <= 0.2 * u.maxStrength)) {
      enterRoutedState(u);
      newlyRouted.push(id);
    }
  }

  // 战果事件：按单位规范顺序（先蓝后红）收集歼灭 / 打散，由节点结束时的战报聚合统一输出
  const deadSet = new Set(dead);
  const routedSet = new Set(newlyRouted);
  for (const id of state.unitIds) {
    const u = state.units[id];
    if (!u) continue;
    if (deadSet.has(id)) {
      if (u.side === 'blue') addOwnKilled(state, u);
      else addEnemyKilled(state, u);
    } else if (routedSet.has(id)) {
      if (u.side === 'blue') addOwnRouted(state, u);
      else if (isVisibleTo(state, 'blue', u)) addEnemyRouted(state, u);
    }
  }
  // 被歼灭单位的 ghost 立即清除
  if (dead.length > 0) {
    state.observation.blue.ghosts = state.observation.blue.ghosts.filter(
      (g) => !deadSet.has(g.unitId),
    );
    state.observation.red.ghosts = state.observation.red.ghosts.filter(
      (g) => !deadSet.has(g.unitId),
    );
  }

  return { effects, newlyRouted: routedSet };
}

// ---------------------------------------------------------------------------
// 组织度恢复 / 自动收拢
// ---------------------------------------------------------------------------

function runRecovery(state: GameState, newlyRouted: Set<string>): void {
  const alive: Unit[] = [];
  for (const id of state.unitIds) {
    const u = state.units[id];
    if (u && u.strength > 0) alive.push(u);
  }
  for (const u of alive) {
    // 本节点刚被打散的单位不因恢复而恢复
    if (newlyRouted.has(u.id)) continue;
    const order = u.order;
    const rallying = !!order && order.status === 'active' && order.kind === 'rally';
    const inContact = alive.some((e) => e.side !== u.side && chebyshev(e.cell, u.cell) <= 1);

    if (u.state === 'normal') {
      if (rallying) {
        // 收拢：即使接敌也按 16 恢复
        u.org = Math.min(100, u.org + 16);
        if (u.org >= 80) {
          order!.status = 'completed';
          u.posture = 'hold';
          if (u.side === 'blue') addRally(state, u);
        }
      } else if (!inContact) {
        const rec = u.posture === 'rally' ? 16 : RECOVERY_BY_POSTURE[u.posture];
        u.org = Math.min(100, Math.round((u.org + rec) * 10) / 10);
      }
    } else {
      if (rallying) {
        // 打散 + 收拢：接敌也按 16 恢复；org ≥ 25 恢复正常；≥ 70 完成收拢 → 待命
        u.org = Math.min(100, u.org + 16);
        if (u.org >= 25) {
          u.state = 'normal';
          if (u.org >= 70) {
            order!.status = 'completed';
            u.posture = 'hold';
            if (u.side === 'blue') addRally(state, u);
          }
        }
      } else if (!inContact) {
        // 打散自动后撤 / 在基地恢复：+6；org ≥ 40 自动恢复正常
        u.org = Math.min(100, u.org + 6);
        if (u.org >= 40) {
          u.state = 'normal';
          u.posture = 'hold';
          if (u.order && u.order.status === 'active') u.order.status = 'cancelled';
        }
      }
    }
  }

}

// ---------------------------------------------------------------------------
// 侦察 / 迷雾 / ghost
// ---------------------------------------------------------------------------

function buildObservation(state: GameState, side: Side): SideObservation {
  const own = aliveOf(state, side);
  const enemySide = enemyOf(side);
  const observed = new Set<CellKey>();
  for (const u of own) {
    const r = detectionRadius(u);
    for (let col = 0; col < 11; col += 1) {
      for (let row = 0; row < 7; row += 1) {
        if (chebyshev({ col, row }, u.cell) <= r) observed.add(coordToKey({ col, row }));
      }
    }
  }
  const detectedEnemyIds: string[] = [];
  for (const id of state.unitIds) {
    const e = state.units[id];
    if (!e || e.side !== enemySide || e.strength <= 0) continue;
    let seen = false;
    for (const u of own) {
      if (chebyshev(u.cell, e.cell) <= detectionRadius(u)) {
        seen = true;
        break;
      }
    }
    if (seen) detectedEnemyIds.push(e.id);
  }
  const observedCells = allCellKeys().filter((k) => observed.has(k));
  return { detectedEnemyIds, observedCells, ghosts: [] };
}

function updateSideObservation(
  state: GameState,
  side: Side,
  node: number,
  prev: SideObservation,
  next: SideObservation,
  mem: EngineMemory,
  emitIntel: boolean,
): SideObservation {
  const enemySide = enemyOf(side);
  const prevDetected = prev.detectedEnemyIds.filter((id) => {
    const u = state.units[id];
    return !!u && u.side === enemySide && u.strength > 0;
  });
  const nextDetected = next.detectedEnemyIds.filter((id) => {
    const u = state.units[id];
    return !!u && u.side === enemySide && u.strength > 0;
  });
  const prevSet = new Set(prevDetected);
  const nextSet = new Set(nextDetected);

  // 既有 ghost：到期（node >= expiresNode）或目标已死亡 → 清除
  let ghosts: GhostContact[] = prev.ghosts.filter((g) => {
    if (node >= g.expiresNode) return false;
    const u = state.units[g.unitId];
    return !!u && u.strength > 0;
  });

  const contacts: ContactEvent[] = [];

  // 1) 脱离接触：上一节点目视、本节点丢失且仍存活 → 生成/刷新 ghost
  for (const id of prevDetected) {
    if (nextSet.has(id)) continue;
    const u = state.units[id];
    if (!u || u.strength <= 0) continue;
    const snap = mem.lastSeen[side].get(id);
    ghosts = ghosts.filter((g) => g.unitId !== id);
    if (!snap) continue; // 没有安全的历史位置时宁可不生成 ghost，也绝不使用当前位置
    const estimated = estimateStrength(snap.strength);
    const ghost: GhostContact = {
      unitId: id,
      cell: { col: snap.cell.col, row: snap.cell.row },
      type: snap.type,
      estimatedStrength: estimated,
      routed: snap.routed,
      lastSeenNode: node - 1,
      expiresNode: node + 2,
    };
    ghosts.push(ghost);
    if (emitIntel) {
      contacts.push({
        kind: 'lost',
        type: snap.type,
        routed: snap.routed,
        cell: { col: snap.cell.col, row: snap.cell.row },
        est: estimated,
      });
    }
  }

  // 2) 新接触 / 重新接触
  const newSeen = new Map<string, SeenSnapshot>();
  for (const id of nextDetected) {
    const u = state.units[id];
    if (!u || u.strength <= 0) continue;
    const routed = u.state === 'routed';
    const current: SeenSnapshot = {
      cell: { col: u.cell.col, row: u.cell.row },
      strength: u.strength,
      routed,
      type: u.type,
    };
    newSeen.set(id, current);
    if (prevSet.has(id)) continue; // 连续目视：不逐节点刷日志

    const ghostIdx = ghosts.findIndex((g) => g.unitId === id);
    if (ghostIdx >= 0) {
      const ghost = ghosts[ghostIdx];
      ghosts.splice(ghostIdx, 1);
      if (emitIntel) {
        const sameCell = ghost.cell.col === u.cell.col && ghost.cell.row === u.cell.row;
        contacts.push({
          kind: 're',
          type: u.type,
          routed,
          cell: { col: u.cell.col, row: u.cell.row },
          est: estimateStrength(u.strength),
          sameCell,
        });
      }
    } else if (emitIntel) {
      contacts.push({
        kind: 'new',
        type: u.type,
        routed,
        cell: { col: u.cell.col, row: u.cell.row },
        est: estimateStrength(u.strength),
      });
    }
  }

  mem.lastSeen[side] = newSeen;
  // 蓝方接触事件先收集，节点结束时统一聚合为一条“接触”战报（避免单个节点刷屏）
  if (emitIntel && activeNodeEvents && contacts.length > 0) {
    activeNodeEvents.contacts.push(...contacts);
  }
  return {
    detectedEnemyIds: nextDetected,
    observedCells: next.observedCells,
    ghosts,
  };
}

/** 重新计算双方观察（侦察/迷雾/ghost），并生成蓝方情报战报。 */
function updateObservations(state: GameState, node: number, emitIntel: boolean): void {
  const mem = getMemory(state);
  const prevBlue = state.observation.blue;
  const prevRed = state.observation.red;
  const nextBlue = buildObservation(state, 'blue');
  const nextRed = buildObservation(state, 'red');
  const blue = updateSideObservation(state, 'blue', node, prevBlue, nextBlue, mem, emitIntel);
  const red = updateSideObservation(state, 'red', node, prevRed, nextRed, mem, false);
  state.observation = { blue, red };
}

// ---------------------------------------------------------------------------
// 告警与时限提醒
// ---------------------------------------------------------------------------

function emitWarnings(state: GameState, node: number): void {
  const ev = activeNodeEvents;
  if (!ev) return;
  const mem = getMemory(state);
  const redAlive = aliveOf(state, 'red');
  const blueCmd = state.units['blue-cmd'];

  // 司令部告急：敌方存活单位距己方司令官 ≤ 2；每 2 节点最多 1 条（全局冷却）
  if (
    blueCmd &&
    blueCmd.strength > 0 &&
    redAlive.length > 0 &&
    node - mem.lastCommanderWarnNode >= 2
  ) {
    const threats = redAlive
      .filter((u) => chebyshev(u.cell, blueCmd.cell) <= 2)
      .sort((a, b) => {
        const da = chebyshev(a.cell, blueCmd.cell);
        const db = chebyshev(b.cell, blueCmd.cell);
        if (da !== db) return da - db;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
    if (threats.length > 0) {
      const t = threats[0];
      ev.warnings.push({
        kind: 'commander',
        type: t.type,
        routed: t.state === 'routed',
        cell: { col: t.cell.col, row: t.cell.row },
      });
      mem.lastCommanderWarnNode = node;
    }
  }

  // 后花园警告：敌方单位进入距蓝方后花园任意格 ≤ 2 的范围；每 2 节点最多 1 条（全局冷却）
  if (
    state.config.backyard &&
    redAlive.length > 0 &&
    node - mem.lastBackyardWarnNode >= 2
  ) {
    const eligible = redAlive
      .map((u) => {
        let dist = Infinity;
        for (const c of BLUE_BACKYARD) {
          const d = chebyshev(u.cell, c);
          if (d < dist) dist = d;
        }
        return { u, dist };
      })
      .filter(({ dist }) => dist <= 2)
      .sort((a, b) => {
        if (a.dist !== b.dist) return a.dist - b.dist;
        return a.u.id < b.u.id ? -1 : a.u.id > b.u.id ? 1 : 0;
      });
    if (eligible.length > 0) {
      const t = eligible[0].u;
      ev.warnings.push({
        kind: 'backyard',
        type: t.type,
        routed: t.state === 'routed',
        cell: { col: t.cell.col, row: t.cell.row },
      });
      mem.lastBackyardWarnNode = node;
    }
  }
}

function emitTimeReminder(state: GameState, node: number): void {
  const mem = getMemory(state);
  if (mem.timeReminderSent) return;
  // 回合制（roundLimit > 0）没有整局倒计时，不提醒“剩余 1 分钟”。
  if (state.config.roundLimit > 0) return;
  if (state.remainingMs <= 60000 && state.remainingMs > 0) {
    mem.timeReminderSent = true;
    addSystem(state, 'system', '剩余 1 分钟，指挥官。');
  }
  void node;
}

// ---------------------------------------------------------------------------
// 开局
// ---------------------------------------------------------------------------

function emptySummary(): SideSummary {
  return {
    initialStrength: INITIAL_STRENGTH,
    remainingStrength: INITIAL_STRENGTH,
    lostStrength: 0,
    killedStrength: 0,
    aliveUnits: 0,
    aliveByType: emptyByType(),
    lostByType: emptyByType(),
    routedUnits: 0,
    routedByType: emptyByType(),
  };
}

function resolveConfig(config: GameConfig): ResolvedGameConfig {
  const rawDuration = Number(config.durationSec);
  const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 300;
  const seed = typeof config.seed === 'number' && Number.isFinite(config.seed) ? config.seed >>> 0 : DEFAULT_SEED;
  // turnLimitMs：0 = 手动结束回合（无部署倒计时，UI 使用）；正数 = 部署窗口上限（兼容旧行为，最大 2 分钟）。
  const rawTurnLimit = Number(config.turnLimitMs);
  const turnLimitMs =
    rawTurnLimit === 0
      ? 0
      : Number.isFinite(rawTurnLimit) && rawTurnLimit > 0
        ? Math.min(120_000, Math.round(rawTurnLimit))
        : TURN_LIMIT_MS;
  // roundLimit：0/未提供 = 按整局时长；正数 = 双方各走完 N 招后按剩余兵力结算（上限 99）。
  const rawRoundLimit = Number(config.roundLimit);
  const roundLimit =
    Number.isFinite(rawRoundLimit) && rawRoundLimit > 0 ? Math.min(99, Math.round(rawRoundLimit)) : 0;
  return {
    durationSec,
    backyard: config.backyard !== false,
    difficulty: config.difficulty ?? 'veteran',
    seed,
    timing: config.timing === 'turn' ? 'turn' : 'auto',
    turnLimitMs,
    roundLimit,
  };
}

/**
 * 创建一局新游戏：部署双方 31 个单位、生成初始观察、写入开局战报、AI 先规划一次。
 */
export function createGame(config: GameConfig): GameState {
  const resolved = resolveConfig(config);
  // auto：节点数即总时长（4 秒/节点）；turn：节点由玩家推进，时限由 remainingMs 控制，totalNodes 无固定值。
  const totalNodes = resolved.timing === 'turn' ? 0 : Math.ceil((resolved.durationSec * 1000) / NODE_MS);
  const { units, unitIds } = createInitialUnits();

  const state: GameState = {
    config: resolved,
    node: 0,
    totalNodes,
    remainingMs: resolved.durationSec * 1000,
    elapsedMs: 0,
    ended: false,
    outcome: null,
    units,
    unitIds,
    stats: { blue: emptySummary(), red: emptySummary() },
    observation: {
      blue: { detectedEnemyIds: [], observedCells: [], ghosts: [] },
      red: { detectedEnemyIds: [], observedCells: [], ghosts: [] },
    },
    intel: [],
    lastEffects: { node: 0, combats: [] },
    ai: { nextPlanNode: 0 },
    nextIntelId: 0,
    nextBatchId: 1,
    rngState: resolved.seed >>> 0,
  };
  memories.set(state, createMemory());
  state.stats = computeStats(state);

  // 开局战报
  pushIntel(state, 'system', '作战开始。战场被迷雾笼罩，派出排级单位前出侦察。');
  pushIntel(
    state,
    'system',
    resolved.backyard
      ? '后花园规则已启用：任何敌方单位进入后花园即判负。'
      : '后花园规则未启用。',
  );

  // 初始观察：双方均无目视接触（仅记录自身照明区域与快照）
  updateObservations(state, 0, false);
  state.stats = computeStats(state);

  // AI 先规划一次（开局即产生订单，第一节点就有动作）
  planAI(state);
  state.stats = computeStats(state);
  return state;
}

// ---------------------------------------------------------------------------
// 节点推进
// ---------------------------------------------------------------------------

/**
 * 推进一个节点/回合：移动 → 后花园判定 → 交战 → 恢复 → 侦察/ghost → 告警 → 胜负 → AI。
 * 原地修改 state；若已结束则直接返回。
 *
 * auto 模式：节点固定 4 秒，忽略 elapsedMs，时限由 node >= totalNodes 判定。
 * turn 模式：elapsedMs 为上一回合实际消耗的毫秒数（由 UI 传入），从 remainingMs 中扣除；
 *            时限由 remainingMs <= 0 或 endByTime() 判定。若设置了 roundLimit > 0，
 *            则在完成第 roundLimit 回合后按剩余兵力结算（整局时限不再结束对局）。
 */
export function advanceNode(state: GameState, elapsedMs?: number): void {
  if (state.ended) return;

  const events = newNodeEvents();
  activeNodeEvents = events;
  try {
    const node = state.node + 1;
    state.node = node;
    if (state.config.timing === 'turn') {
      const rawElapsed = typeof elapsedMs === 'number' && Number.isFinite(elapsedMs) ? elapsedMs : 0;
      if (state.config.roundLimit > 0) {
        // 回合制：没有整局时限；仍按实际耗时推进时钟/统计，remainingMs 仅作参考。
        const elapsed = Math.max(0, rawElapsed);
        state.elapsedMs += elapsed;
        state.remainingMs = Math.max(0, state.remainingMs - elapsed);
      } else {
        const elapsed = Math.min(Math.max(0, rawElapsed), state.remainingMs);
        state.elapsedMs += elapsed;
        state.remainingMs = Math.max(0, state.remainingMs - elapsed);
      }
    } else {
      state.elapsedMs += NODE_MS;
      state.remainingMs = Math.max(0, state.config.durationSec * 1000 - node * NODE_MS);
    }
    state.lastEffects = { node, combats: [] };

    // ---------- 1) 移动阶段 ----------
    const snap = takeMovementSnapshot(state);
    const plans = new Map<string, MovePlan>();
    for (const id of state.unitIds) {
      const u = state.units[id];
      if (u && u.strength > 0) plans.set(id, planMovement(u, snap));
    }
    // 同时落位
    for (const id of state.unitIds) {
      const plan = plans.get(id);
      if (!plan || plan.steps.length === 0) continue;
      const u = state.units[id];
      const last = plan.steps[plan.steps.length - 1];
      u.cell = { col: last.col, row: last.row };
    }
    // 到达完成 / 突围损失 / 强行军疲劳
    const arrivals: ArrivalEvent[] = [];
    const routedInMovement = new Set<string>();
    for (const id of state.unitIds) {
      const u = state.units[id];
      if (u) processMovementResult(state, u, plans.get(id) ?? EMPTY_PLAN, arrivals, routedInMovement);
    }
    events.arrivals = arrivals;

    // ---------- 2) 后花园（早于交战，立刻结束） ----------
    if (checkBackyard(state)) {
      flushNodeIntel(state);
      return;
    }

    // ---------- 3) 交战阶段 ----------
    const combat = runCombat(state);
    state.lastEffects = { node, combats: combat.effects };

    // ---------- 4) 组织度恢复 / 自动收拢（本节点刚被打散者不恢复） ----------
    const routedThisNode = new Set<string>([...routedInMovement, ...combat.newlyRouted]);
    runRecovery(state, routedThisNode);

    // ---------- 5) 侦察 / 迷雾 / ghost（接触事件在节点结束时聚合） ----------
    updateObservations(state, node, true);

    // ---------- 6) 告警、时限提醒 ----------
    emitWarnings(state, node);
    emitTimeReminder(state, node);

    // ---------- 7) 胜负判定 ----------
    if (checkVictory(state, node)) {
      flushNodeIntel(state);
      return;
    }

    // ---------- 8) 统计 / AI 规划 / 战报落盘 ----------
    state.stats = computeStats(state);
    planAI(state);
    flushNodeIntel(state);
  } finally {
    activeNodeEvents = null;
  }
}

/** 供测试/脚本使用：当前节点序号。 */
export function nodeIndex(state: GameState): number {
  return state.node;
}

/** 供测试/脚本使用：读取某方基地格键。 */
export function baseKey(side: Side): CellKey {
  return BASE_KEY[side];
}

// ---------------------------------------------------------------------------
// 命令入口
// ---------------------------------------------------------------------------

/**
 * 提交命令：先预览，任何错误则原子拒绝；全部通过后写入单位订单。
 * 返回 SubmitResult 并附带 accepted（被接受订单的单位 id）。
 */
export function submitCommand(state: GameState, text: string): SubmitResultWithAccepted {
  return executeCommand(state, text);
}

// ---------------------------------------------------------------------------
// Game 类（UI 主入口）
// ---------------------------------------------------------------------------

/**
 * 一局游戏的便捷封装：
 *   const game = new Game({ durationSec: 300, backyard: true, difficulty: 'veteran' });
 *   game.preview(text); game.submit(text); game.advanceNode(); game.state;
 *
 * state 始终为同一个对象（原地推进），Game.state 永远指向最新状态。
 */
export class Game implements GameApi {
  state: GameState;

  constructor(config: GameConfig) {
    this.state = createGame(config);
  }

  preview(text: string): CommandPreview {
    return previewCommand(this.state, text);
  }

  submit(text: string): SubmitResultWithAccepted {
    return submitCommand(this.state, text);
  }

  advanceNode(elapsedMs?: number): void {
    advanceNode(this.state, elapsedMs);
  }

  /** turn 模式：整体倒计时归零时立即结算时限胜负。 */
  endByTime(): boolean {
    return endByTime(this.state);
  }

  /** 当前战场时钟（{ clock, phase }）。 */
  get clock(): { clock: string; phase: string } {
    return getClock(this.state);
  }
}

/** 单位所在格键（供外部测试/UI 辅助）。 */
export function cellOf(unit: Unit): CellKey {
  return coordToKey(unit.cell);
}

/** 从格键读取坐标（非法格键返回 null）。 */
export function cellCoord(key: CellKey): Coord | null {
  return isValidCellKey(key) ? keyToCoord(key) : null;
}
