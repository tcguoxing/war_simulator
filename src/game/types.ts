/**
 * 战争模拟器 — 共享类型契约（UI 与引擎的唯一接口定义）
 *
 * 坐标：col 0..10 → A..K，row 0..6 → 1..7。
 * 单元：每方 31 个作战单位 + 7500 初始兵力。
 *   1 司令官（120） + 3 师部（300×3） + 9 团部（200×9） + 9 营（400×9） + 9 排（120×9）
 */

export type Side = 'blue' | 'red';

export type UnitType = 'commander' | 'division' | 'regiment' | 'battalion' | 'platoon';

/** 行动 / 姿态。同一套名字既描述命令，也描述单位当前姿态。 */
export type Posture =
  | 'hold' // 待命
  | 'defend' // 防守
  | 'attack' // 进攻
  | 'move' // 行进
  | 'recon' // 侦察
  | 'retreat' // 撤退
  | 'breakout' // 突围
  | 'rally'; // 收拢

export type OrderKind = Posture;

export type UnitState = 'normal' | 'routed';

export type Difficulty = 'recruit' | 'veteran' | 'ace';

export type OutcomeReason = 'commander' | 'force' | 'backyard' | 'time' | 'rounds';

/**
 * 计时模式：
 * - 'auto'：旧式 4 秒自动节点（引擎测试/模拟脚本默认，时间由节点数决定）。
 * - 'turn'：玩家回合制。每个节点是一个部署回合；UI 在玩家按 Enter 或旧版部署窗口
 *   到期时调用 advanceNode(elapsedMs)。默认整局倒计时按真实时间流逝，由 endByTime() 结束；
 *   设置 roundLimit 后改为按回合数结束（没有整局倒计时）。
 */
export type TimingMode = 'auto' | 'turn';

/** 地图上的四个集结点/阵地编号。 */
export type PostId = 'A' | 'B' | 'C' | 'D';

/** 集结点/阵地：固定格；该格上的我方单位组成同名“集团”（如 C集团）。 */
export interface PostPoint {
  id: PostId;
  name: string;
  cell: Coord;
}

export interface Coord {
  /** 0..10 → A..K */
  col: number;
  /** 0..6 → 1..7 */
  row: number;
}

/** 例如 "A5" */
export type CellKey = string;

export interface GameConfig {
  /** 对局时长（秒）。UI 提供 300 / 600；测试可用更短的值。 */
  durationSec: number;
  /** 是否启用后花园规则：任一敌方单位进入我方后花园，我方立即判负。 */
  backyard: boolean;
  difficulty: Difficulty;
  /** 可选随机种子，便于复现与测试。 */
  seed?: number;
  /** 计时模式，默认 'auto'（4 秒自动节点）；UI 使用 'turn'（玩家按 Enter 手动结束回合并推进）。 */
  timing?: TimingMode;
  /**
   * 每个部署回合的等待上限（毫秒），仅 turn 模式使用。
   * 0 = 手动结束回合（没有部署倒计时，UI 使用）；正数 = 窗口上限（最大 120000，兼容旧行为）；
   * 未提供时默认 120000。
   */
  turnLimitMs?: number;
  /**
   * 对局轮数上限（可选）：>0 时按“回合数”结束——双方各走完 N 招（玩家按 Enter N 次）后，
   * 按剩余兵力/存活单位数结算；整局时长不再作为结束条件（UI 的 8/12 回合模式使用）。
   * 0 或未提供 = 按整局时长结算（5/10 分钟）。
   */
  roundLimit?: number;
}

export interface ResolvedGameConfig {
  durationSec: number;
  backyard: boolean;
  difficulty: Difficulty;
  seed: number;
  timing: TimingMode;
  turnLimitMs: number;
  /** 0 = 按整局时长；>0 = 按回合数（双方各 N 招）结束。 */
  roundLimit: number;
}

export interface Order {
  kind: OrderKind;
  target: Coord | null;
  /** 目标格 "A5"；无目标为 null。 */
  targetKey: CellKey | null;
  /** 强行军 / 1 节点内到达：速度 +1，代价是 2 个节点内战斗力 65%。 */
  forced: boolean;
  issuedNode: number;
  batchId: number;
  status: 'active' | 'completed' | 'cancelled';
  /** 同一批命令覆盖的单位数（用于战报聚合）。 */
  batchSize: number;
}

export interface Unit {
  id: string;
  side: Side;
  type: UnitType;
  /** 全称：司令官 / 1师部 / 1师1团部 / 2师3营 / 2师3营1排 */
  name: string;
  /** 局部名：司令官 / 1师部 / 1团部 / 3营 / 1排 */
  localName: string;
  /** 1..3；司令官为 null */
  division: number | null;
  /** 全局团号 1..9；师部/司令官为 null */
  regiment: number | null;
  /** 全局营号 1..9；师部/团部/司令官为 null */
  battalion: number | null;
  /** 全局排号 1..9；仅排有值 */
  platoon: number | null;
  /** 指挥链上级（排→营，营→团部，团部→师部，师部/司令官无上级） */
  parentId: string | null;
  cell: Coord;
  strength: number;
  maxStrength: number;
  /** 组织度 0..100；<=0 或兵力 <= 20% 时进入打散状态。 */
  org: number;
  state: UnitState;
  posture: Posture;
  order: Order | null;
  /** 剩余疲惫节点数；>0 时战斗力 ×0.65。 */
  fatigue: number;
  /** 基础每节点机动格数。 */
  speed: number;
  /** 基础侦察半径（切比雪夫距离）。侦察姿态额外 +1。 */
  detection: number;
  /** 进攻系数。 */
  attackFactor: number;
  isCommander: boolean;
}

export type IntelKind = 'system' | 'intel' | 'friendly' | 'enemy' | 'combat' | 'warning' | 'success';

export interface IntelEntry {
  id: number;
  node: number;
  /** 战场时钟，如 "08:24" */
  clock: string;
  /** 拂晓 / 上午 / 正午 / 下午 / 黄昏 / 夜晚 */
  phase: string;
  kind: IntelKind;
  text: string;
  /** 事件发生地，可选 */
  cell?: CellKey;
}

export interface GhostContact {
  unitId: string;
  cell: Coord;
  type: UnitType;
  /** 最后一次目视时的估计兵力（取整到 10） */
  estimatedStrength: number;
  routed: boolean;
  lastSeenNode: number;
  /** 到该节点后从地图上消失（不含该节点） */
  expiresNode: number;
}

export interface SideObservation {
  /** 当前处于目视接触中的敌方单位 id */
  detectedEnemyIds: string[];
  /** 己方单位当前照亮的格子（用于绘制迷雾） */
  observedCells: CellKey[];
  /** 失去接触后的最后已知位置 */
  ghosts: GhostContact[];
}

export interface CombatEffect {
  /** 受击单位所在格 */
  cell: CellKey;
  /** 受击方 */
  side: Side;
  /** 本节点在该格承受的兵力损失 */
  casualties: number;
  /** 受击单位 id */
  targetIds: string[];
}

export interface NodeEffects {
  node: number;
  combats: CombatEffect[];
}

export interface SideSummary {
  initialStrength: number;
  remainingStrength: number;
  lostStrength: number;
  /** 本方能确认的敌方损失（= 敌方 lostStrength） */
  killedStrength: number;
  aliveUnits: number;
  aliveByType: Record<UnitType, number>;
  lostByType: Record<UnitType, number>;
  routedUnits: number;
  routedByType: Record<UnitType, number>;
}

export interface Stats {
  blue: SideSummary;
  red: SideSummary;
}

export interface GameOutcome {
  winner: Side | 'draw';
  reason: OutcomeReason;
  node: number;
  /** 面向玩家的标题：胜利 / 战败 / 平局 */
  title: string;
  /** 一句话说明 */
  detail: string;
}

/** AI 内部状态；字段由引擎与 AI 自行维护，UI 不读取。 */
export interface AIState {
  nextPlanNode: number;
  [key: string]: unknown;
}

export interface GameState {
  config: ResolvedGameConfig;
  /** 已完成/正在进行的节点序号；开局为 0，第一次推进后为 1。 */
  node: number;
  totalNodes: number;
  /** 整局剩余毫秒（限时模式）；回合模式下仍按实际耗时扣减，但不作为结束条件。 */
  remainingMs: number;
  /** 真实已进行毫秒（turn 按玩家推进时累计、不含暂停；auto 按节点累计），用于战报“用时”。 */
  elapsedMs: number;
  ended: boolean;
  outcome: GameOutcome | null;
  units: Record<string, Unit>;
  unitIds: string[];
  stats: Stats;
  observation: Record<Side, SideObservation>;
  /** 面向玩家的战场通报，按时间顺序追加。 */
  intel: IntelEntry[];
  /** 最近一个节点产生的战斗特效数据。 */
  lastEffects: NodeEffects;
  ai: AIState;
  nextIntelId: number;
  nextBatchId: number;
  rngState: number;
}

export interface CommandItem {
  index: number;
  clause: string;
  kind: OrderKind;
  target: Coord | null;
  targetKey: CellKey | null;
  targetSource: 'explicit' | 'auto' | 'base' | 'none';
  forced: boolean;
  unitIds: string[];
  unitNames: string[];
  selectorText: string[];
  skippedRouted: string[];
  warnings: string[];
  /** 人类可读摘要，如 "2师3营 → 进攻 A5区" */
  summary: string;
}

export interface CommandError {
  index: number;
  clause: string;
  message: string;
}

export interface CommandPreview {
  ok: boolean;
  items: CommandItem[];
  errors: CommandError[];
  warnings: string[];
}

export interface SubmitResult extends CommandPreview {
  message: string;
}

/** 引擎导出函数签名（实现于 engine.ts / index.ts） */
export interface GameApi {
  preview(text: string): CommandPreview;
  submit(text: string): SubmitResult;
  advanceNode(elapsedMs?: number): void;
  endByTime?(): boolean;
}
