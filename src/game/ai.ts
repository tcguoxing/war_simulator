/**
 * 战争模拟器 · 红方 AI（三档：recruit / veteran / ace）
 *
 * 公平性约束：
 *   - 只读取 state.observation.red（detectedEnemyIds / ghosts）以及固定的蓝方基地/后花园坐标。
 *   - 绝不遍历或读取未被红方目视的蓝方单位（state.units 只按 detectedEnemyIds 查找）。
 *   - 不直接改位置/兵力；所有订单都经 orders.applyOrderSpecs 生效。
 *
 * 节奏（侦察 → 接触 → 协同进攻）：
 *   - 开局阶段（node < engageNode）：侦察排前出至 G 线（G4/G3/G5…）建立观察；主力营与穿插分队
 *     向 G 线（同排）集结并原地防守，不主动接敌；预备队/指挥机关/后卫排留守。
 *   - 到达 engageNode 后：有目视目标 → 以 2–4 营协同进攻；无目视 → 向蓝方基地 B6 推进。
 *   - turn 模式：除节点阈值外，还按整局进度兜底（engageProgress / flankProgress），避免玩家花大量时间读图、
 *     搜索部队或迟迟不结束回合导致 AI 来不及展开；限时模式按真实时间进度、回合模式按已完成回合数占比；
 *     与节点阈值取先到者，auto 模式不启用。
 *   - 后花园规则启用时，穿插分队在 flankStartNode 后启动，目标是蓝方后花园附近已探明的守军
 *     （或直接扑向 B7），力求破口进入后花园；蓝方逼近红方后花园时优先回防/拦截。
 *
 * 难度差异仅通过反应周期、协同数量、侦察密度、穿插与冒险程度体现：
 *   recruit：每 3 节点规划；2 营协同；2 排侦察；2 营预备队；不穿插；不追 ghost；不针对 HQ；node 5 才转入进攻。
 *   veteran：每 2 节点规划；3 营协同；3 排侦察；1 营预备队；2 营 + 1 排穿插；追 ghost；node 4 转入进攻。
 *   ace：每 1 节点规划；4 营协同；4 排侦察；无预备队；2 营 + 1 排穿插；优先打 HQ；追 ghost；node 3 转入进攻。
 */
import type {
  AIState,
  CellKey,
  Coord,
  Difficulty,
  GameState,
  Side,
  Unit,
  UnitType,
} from './types';
import {
  BLUE_BACKYARD,
  BLUE_BASE,
  baseKeyOf,
  chebyshev,
  coordToKey,
  keyToCoord,
  RED_BACKYARD,
  RED_BASE,
} from './scenario';
import { applyOrderSpecs } from './orders';
import type { OrderSpec } from './orders';

export interface AIParams {
  /** 规划周期（节点）。 */
  cadence: number;
  /** 侦察排数量。 */
  reconCount: number;
  /** 侦察目标格（按优先级；G 线观察点）。 */
  reconTargets: string[];
  /** 最早转入进攻的节点：此前只集结/防守，不主动接敌。 */
  engageNode: number;
  /** 后花园穿插分队启动节点。 */
  flankStartNode: number;
  /**
   * turn 模式下的进度兜底：整局已进行到该比例时也转入进攻。
   * 限时模式按真实时间进度，回合模式按已完成回合数/总回合数；
   * 回合推进慢（例如玩家长时间读图/搜索部队、迟迟不按 Enter 结束回合）时，避免 AI 还没展开对局就结束；
   * 仍与 engageNode 取“先到者”，回合推进快时节奏不变。
   */
  engageProgress?: number;
  /** turn 模式下的时间兜底：整局已进行到该比例时启动穿插分队。 */
  flankProgress?: number;
  /** 协同进攻的营数。 */
  coordination: number;
  /** 每轮最多同时组织的进攻集群数。 */
  maxGroups: number;
  /** 留在基地附近的预备营数。 */
  reserveBattalions: number;
  /** 后花园穿插分队（仅后花园规则启用时生效）：营数 / 排数。 */
  flankBattalions: number;
  flankPlatoons: number;
  /** 无目视时是否追击 ghost（最后接触位置）。 */
  ghostChase: boolean;
  /** 是否优先打击指挥机关。 */
  hqPriority: boolean;
  /** 无接触时是否向蓝方基地推进。 */
  advanceOnBase: boolean;
}

export const AI_PARAMS: Record<Difficulty, AIParams> = {
  recruit: {
    cadence: 3,
    reconCount: 2,
    reconTargets: ['G4', 'G3'],
    engageNode: 5,
    flankStartNode: 99,
    engageProgress: 0.4,
    coordination: 2,
    maxGroups: 2,
    reserveBattalions: 2,
    flankBattalions: 0,
    flankPlatoons: 0,
    ghostChase: false,
    hqPriority: false,
    advanceOnBase: true,
  },
  veteran: {
    cadence: 2,
    reconCount: 3,
    reconTargets: ['G4', 'G3', 'G5'],
    engageNode: 4,
    flankStartNode: 4,
    engageProgress: 0.3,
    flankProgress: 0.35,
    coordination: 3,
    maxGroups: 2,
    reserveBattalions: 1,
    flankBattalions: 2,
    flankPlatoons: 1,
    ghostChase: true,
    hqPriority: false,
    advanceOnBase: true,
  },
  ace: {
    cadence: 1,
    reconCount: 4,
    reconTargets: ['G4', 'G3', 'G5', 'G2'],
    engageNode: 3,
    flankStartNode: 3,
    engageProgress: 0.2,
    flankProgress: 0.25,
    coordination: 4,
    maxGroups: 2,
    reserveBattalions: 0,
    flankBattalions: 2,
    flankPlatoons: 1,
    ghostChase: true,
    hqPriority: true,
    advanceOnBase: true,
  },
};

/** 蓝方固定公开信息：基地 B6 与后花园（用于进攻/穿插目标，不读取蓝方单位）。 */
const BLUE_BASE_KEY = baseKeyOf('blue');
const FLANK_TARGET_KEY = 'B7';
const FLANK_TARGET: Coord = keyToCoord(FLANK_TARGET_KEY) as Coord;
/** 主力/穿插分队的集结线：G 列（同排）。 */
const STAGE_COL = 6;
/** 红方基地附近的预备队警戒格。 */
const RESERVE_POSTS: CellKey[] = ['I2', 'I1', 'I3'];
/** 红方后花园附近的排级警戒格。 */
const REAR_GUARD_POSTS: CellKey[] = ['H2', 'H3', 'H4'];

const BASE_VALUE: Record<UnitType, number> = {
  commander: 120,
  division: 70,
  regiment: 40,
  battalion: 32,
  platoon: 14,
};

const HQ_TYPES: ReadonlySet<UnitType> = new Set<UnitType>(['commander', 'division', 'regiment']);

interface TargetInfo {
  cellKey: CellKey;
  cell: Coord;
  score: number;
  urgent: boolean;
  ghost: boolean;
}

interface PlannedOrder {
  kind: 'attack' | 'defend' | 'recon' | 'breakout';
  target: Coord | null;
  unitIds: string[];
}

function addPlanned(
  planned: Map<string, PlannedOrder>,
  kind: PlannedOrder['kind'],
  target: Coord | null,
  unitId: string,
): void {
  const key = target ? `${kind}|${coordToKey(target)}` : `${kind}|inplace`;
  let g = planned.get(key);
  if (!g) {
    g = { kind, target: target ? { col: target.col, row: target.row } : null, unitIds: [] };
    planned.set(key, g);
  }
  if (!g.unitIds.includes(unitId)) g.unitIds.push(unitId);
}

function minDistTo(cell: Coord, cells: Coord[]): number {
  let d = Infinity;
  for (const c of cells) {
    const v = chebyshev(cell, c);
    if (v < d) d = v;
  }
  return d;
}

function sortedBy<T>(items: T[], cmp: (a: T, b: T) => number): T[] {
  return [...items].sort(cmp);
}

function cmpId(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** 单位订单是否是指向某格的 active 进攻。 */
function activeAttackTo(u: Unit, cellKey: CellKey): boolean {
  const o = u.order;
  return !!o && o.status === 'active' && o.kind === 'attack' && o.targetKey === cellKey;
}

/** 单位当前是否在“原地防守”（active 原地防守，或已完成原地防守）。 */
function guardingInPlace(u: Unit): boolean {
  const o = u.order;
  if (o && o.status === 'active') return o.kind === 'defend' && o.targetKey === null;
  return u.posture === 'defend';
}

/** 单位是否已在/正前往某警戒格防守。 */
function guardingAt(u: Unit, postKey: CellKey): boolean {
  const o = u.order;
  if (o && o.status === 'active') return o.kind === 'defend' && o.targetKey === postKey;
  return u.posture === 'defend' && coordToKey(u.cell) === postKey;
}

/** 集结格：G 列同排。 */
function stageCellFor(u: Unit): Coord {
  return { col: STAGE_COL, row: u.cell.row };
}

function stageKeyFor(u: Unit): CellKey {
  return coordToKey(stageCellFor(u));
}

/**
 * 红方 AI 规划入口。
 * 开局（node=0）与每个节点结束后由 engine 调用；内部按难度 cadence 决定是否真正重新规划。
 * 仅通过 applyOrderSpecs 写入订单；已有且仍合理的 active 订单保持不覆盖。
 */
export function planAI(state: GameState): void {
  const params = AI_PARAMS[state.config.difficulty] ?? AI_PARAMS.veteran;
  const ai = state.ai as AIState & { planCount?: number };
  if (state.node < ai.nextPlanNode) return;
  ai.nextPlanNode = state.node + params.cadence;
  ai.planCount = (typeof ai.planCount === 'number' ? ai.planCount : 0) + 1;

  const node = state.node;
  // turn 模式：回合由玩家按 Enter 推进。按节点数触发的进攻可能来不及展开（玩家读图/搜索慢、
  // 回合数少），因此加一个“整局进度”兜底；与节点阈值取先到者，回合推进快时节奏与 auto 模式一致。
  // - 限时模式：进度 = 已流逝真实时间 / 整局时长；
  // - 回合模式（roundLimit > 0）：进度 = 已完成回合 / 总回合数。
  const isTurn = state.config.timing === 'turn';
  const roundLimit = state.config.roundLimit;
  const durationMs = state.config.durationSec * 1000;
  const progress =
    roundLimit > 0
      ? Math.min(1, Math.max(0, node / roundLimit))
      : isTurn && durationMs > 0
        ? Math.min(1, Math.max(0, (durationMs - state.remainingMs) / durationMs))
        : 0;
  const engagePhase = node >= params.engageNode || (isTurn && params.engageProgress !== undefined && progress >= params.engageProgress);
  const backyardEnabled = state.config.backyard;
  const flankEnabled = backyardEnabled && params.flankBattalions + params.flankPlatoons > 0;
  const flankActive =
    flankEnabled &&
    (node >= params.flankStartNode || (isTurn && params.flankProgress !== undefined && progress >= params.flankProgress));

  const side: Side = 'red';
  const own: Unit[] = [];
  for (const id of state.unitIds) {
    const u = state.units[id];
    if (u && u.side === side && u.strength > 0) own.push(u);
  }
  const normal = own.filter((u) => u.state === 'normal');
  const platoons = normal.filter((u) => u.type === 'platoon');
  const battalions = normal.filter((u) => u.type === 'battalion');
  const hqs = normal.filter(
    (u) => u.type === 'commander' || u.type === 'division' || u.type === 'regiment',
  );

  // ---- 1) 角色划分：穿插分队、预备队、主力 ----
  const flankPlatoonIds: string[] = [];
  if (flankEnabled && params.flankPlatoons > 0) {
    const sorted = sortedBy(platoons, (a, b) => {
      const da = chebyshev(a.cell, FLANK_TARGET);
      const db = chebyshev(b.cell, FLANK_TARGET);
      if (da !== db) return da - db;
      if (a.cell.row !== b.cell.row) return b.cell.row - a.cell.row;
      return cmpId(a, b);
    });
    for (const u of sorted.slice(0, params.flankPlatoons)) flankPlatoonIds.push(u.id);
  }
  const flankPlatoonSet = new Set(flankPlatoonIds);

  const flankBnIds: string[] = [];
  if (flankEnabled && params.flankBattalions > 0) {
    const sorted = sortedBy(battalions, (a, b) => {
      const da = chebyshev(a.cell, FLANK_TARGET);
      const db = chebyshev(b.cell, FLANK_TARGET);
      if (da !== db) return da - db;
      if (a.cell.row !== b.cell.row) return b.cell.row - a.cell.row;
      return cmpId(a, b);
    });
    for (const u of sorted.slice(0, params.flankBattalions)) flankBnIds.push(u.id);
  }
  const flankBnSet = new Set(flankBnIds);

  const reserveBnIds: string[] = [];
  if (params.reserveBattalions > 0) {
    const candidates = sortedBy(
      battalions.filter((u) => !flankBnSet.has(u.id)),
      (a, b) => {
        const da = chebyshev(a.cell, RED_BASE);
        const db = chebyshev(b.cell, RED_BASE);
        if (da !== db) return da - db;
        if (a.cell.row !== b.cell.row) return a.cell.row - b.cell.row;
        return cmpId(a, b);
      },
    );
    for (const u of candidates.slice(0, params.reserveBattalions)) reserveBnIds.push(u.id);
  }
  const reserveBnSet = new Set(reserveBnIds);

  const mainBns = battalions.filter((u) => !flankBnSet.has(u.id) && !reserveBnSet.has(u.id));
  const flankBns = battalions.filter((u) => flankBnSet.has(u.id));
  const flankPlatoons = platoons.filter((u) => flankPlatoonSet.has(u.id));
  const flankUnits: Unit[] = [...flankBns, ...flankPlatoons];

  // ---- 2) 视野：只读红方观察 + 固定坐标 ----
  const detectedEnemies: Unit[] = [];
  for (const id of state.observation.red.detectedEnemyIds) {
    const u = state.units[id];
    if (u && u.side === 'blue' && u.strength > 0) detectedEnemies.push(u);
  }
  const ghosts = state.observation.red.ghosts.filter((g) => g.estimatedStrength > 0);

  // ---- 3) 目标构建 ----
  const urgentDist = (cell: Coord): number =>
    Math.min(minDistTo(cell, RED_BACKYARD), chebyshev(cell, RED_BASE));

  const detectedByCell = new Map<CellKey, TargetInfo>();
  for (const e of detectedEnemies) {
    const cellKey = coordToKey(e.cell);
    const urgent = urgentDist(e.cell) <= 2;
    let score = BASE_VALUE[e.type];
    if (params.hqPriority && HQ_TYPES.has(e.type)) score += 30;
    if (e.state === 'routed') score += 8;
    if (urgent) score += 150;
    let nearDist = 0;
    if (mainBns.length > 0) {
      nearDist = Math.min(...mainBns.map((b) => chebyshev(b.cell, e.cell)));
    }
    score -= Math.min(nearDist, 10) * 2;
    const prev = detectedByCell.get(cellKey);
    if (!prev || score > prev.score) {
      detectedByCell.set(cellKey, {
        cellKey,
        cell: { col: e.cell.col, row: e.cell.row },
        score,
        urgent: urgent || (prev ? prev.urgent : false),
        ghost: false,
      });
    } else if (urgent) {
      prev.urgent = true;
      prev.score = Math.max(prev.score, score);
    }
  }
  const detectedTargets = sortedBy(Array.from(detectedByCell.values()), (a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.cellKey < b.cellKey ? -1 : a.cellKey > b.cellKey ? 1 : 0;
  });
  const anyUrgent = detectedTargets.some((t) => t.urgent);

  let targets: TargetInfo[] = detectedTargets;
  if (targets.length === 0 && params.ghostChase && ghosts.length > 0 && engagePhase) {
    const ghostTargets: TargetInfo[] = ghosts.map((g) => {
      const nearDist =
        mainBns.length > 0 ? Math.min(...mainBns.map((b) => chebyshev(b.cell, g.cell))) : 0;
      return {
        cellKey: coordToKey(g.cell),
        cell: { col: g.cell.col, row: g.cell.row },
        score: 100 + g.lastSeenNode * 3 - Math.min(nearDist, 10) * 2,
        urgent: false,
        ghost: true,
      };
    });
    ghostTargets.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.cellKey < b.cellKey ? -1 : 1;
    });
    targets = ghostTargets;
  }
  if (!engagePhase) targets = [];
  const targetCellSet = new Set<CellKey>(targets.map((t) => t.cellKey));

  // ---- 4) 订单规划 ----
  const planned = new Map<string, PlannedOrder>();
  const assigned = new Set<string>();

  const isCommitted = (u: Unit): boolean => {
    const o = u.order;
    if (!o || o.status !== 'active' || o.kind !== 'attack' || !o.targetKey) return false;
    return targetCellSet.has(o.targetKey);
  };
  /** 主力营是否可被重新指派（无订单、或进攻订单已失效/指向推进目标）。 */
  const mainAvailable = (u: Unit): boolean => {
    if (assigned.has(u.id)) return false;
    const o = u.order;
    if (!o || o.status !== 'active') return true;
    if (o.kind === 'attack') return !isCommitted(u);
    return false;
  };
  /** 预备队被紧急回防/拦截时是否可调用（原地/机动防守或空闲均可）。 */
  const reserveAvailableForUrgent = (u: Unit): boolean => {
    if (assigned.has(u.id)) return false;
    const o = u.order;
    if (!o || o.status !== 'active') return true;
    if (o.kind === 'attack') return !isCommitted(u);
    if (o.kind === 'defend') return true;
    return false;
  };
  const planAttack = (cellKey: CellKey, cell: Coord, u: Unit): void => {
    if (activeAttackTo(u, cellKey)) return;
    addPlanned(planned, 'attack', cell, u.id);
    assigned.add(u.id);
  };
  const planStage = (u: Unit): void => {
    const key = stageKeyFor(u);
    if (guardingAt(u, key)) return;
    const o = u.order;
    if (o && o.status === 'active' && o.kind === 'defend' && o.targetKey === key) return;
    addPlanned(planned, 'defend', stageCellFor(u), u.id);
    assigned.add(u.id);
  };

  // ---- 4a) 集结阶段：主力与穿插分队向 G 线集结、原地防守 ----
  if (!engagePhase) {
    for (const b of mainBns) planStage(b);
    for (const f of flankUnits) planStage(f);
  }

  // ---- 4b) 主力：成组协同进攻（engage 之后） ----
  if (engagePhase) {
    let groups = 0;
    for (const t of targets) {
      if (groups >= params.maxGroups) break;
      const existing = battalions.filter((b) => activeAttackTo(b, t.cellKey)).length;
      const need = params.coordination - existing;
      if (need <= 0) continue;
      const pool: Unit[] = [
        ...mainBns,
        ...(t.urgent ? battalions.filter((b) => reserveBnSet.has(b.id)) : []),
      ];
      const available = pool.filter((b) =>
        t.urgent
          ? reserveBnSet.has(b.id)
            ? reserveAvailableForUrgent(b)
            : mainAvailable(b)
          : mainAvailable(b),
      );
      const candidates = sortedBy(available, (a, b) => {
        const da = chebyshev(a.cell, t.cell);
        const db = chebyshev(b.cell, t.cell);
        if (da !== db) return da - db;
        return cmpId(a, b);
      });
      // 不孤军深入：新集群至少 2 营（紧急回防除外）
      const minGroup = t.urgent ? 1 : 2;
      const chosen = candidates.slice(0, Math.max(0, need));
      if (chosen.length === 0) continue;
      if (existing === 0 && chosen.length < minGroup) continue;
      for (const b of chosen) planAttack(t.cellKey, t.cell, b);
      groups += 1;
    }

    // 余部：加入主攻方向或向蓝方基地推进
    const availableMain = mainBns.filter((b) => mainAvailable(b));
    if (targets.length === 0) {
      if (params.advanceOnBase) {
        for (const b of availableMain) {
          if (!activeAttackTo(b, BLUE_BASE_KEY)) {
            addPlanned(planned, 'attack', BLUE_BASE, b.id);
            assigned.add(b.id);
          }
        }
      }
    } else {
      let spare = availableMain.filter((b) => !assigned.has(b.id));
      if (spare.length === 1) {
        const primary = targets.find(
          (t) =>
            (planned.get(`attack|${t.cellKey}`)?.unitIds.length ?? 0) > 0 ||
            battalions.some((b) => activeAttackTo(b, t.cellKey)),
        );
        if (primary) {
          planAttack(primary.cellKey, primary.cell, spare[0]);
          spare = [];
        }
      }
      if (spare.length >= 2 && params.advanceOnBase) {
        for (const b of spare) {
          if (!activeAttackTo(b, BLUE_BASE_KEY)) {
            addPlanned(planned, 'attack', BLUE_BASE, b.id);
            assigned.add(b.id);
          }
        }
      } else if (spare.length === 1 && params.advanceOnBase) {
        const b = spare[0];
        if (!activeAttackTo(b, BLUE_BASE_KEY)) {
          addPlanned(planned, 'attack', BLUE_BASE, b.id);
          assigned.add(b.id);
        }
      }
    }
  }

  // ---- 4c) 穿插分队：后花园启用时，node ≥ flankStartNode 后向蓝方后花园方向穿插 ----
  if (flankUnits.length > 0 && flankActive) {
    let flankTarget: { cellKey: CellKey; cell: Coord } | null = null;
    if (detectedTargets.length > 0) {
      const urgentTarget = detectedTargets.find((t) => t.urgent);
      if (anyUrgent && urgentTarget) {
        // 蓝方逼近红方后花园：回防/拦截
        flankTarget = { cellKey: urgentTarget.cellKey, cell: urgentTarget.cell };
      } else {
        // 目标是蓝方后花园附近已探明的守军（离蓝方后花园最近者），边打边向 B7 推进
        let best: {
          byBackyard: number;
          toFlank: number;
          cellKey: CellKey;
          cell: Coord;
        } | null = null;
        for (const e of detectedEnemies) {
          const byBackyard = minDistTo(e.cell, BLUE_BACKYARD);
          let toFlank = Infinity;
          for (const f of flankUnits) toFlank = Math.min(toFlank, chebyshev(f.cell, e.cell));
          const k = coordToKey(e.cell);
          if (
            !best ||
            byBackyard < best.byBackyard ||
            (byBackyard === best.byBackyard && toFlank < best.toFlank) ||
            (byBackyard === best.byBackyard && toFlank === best.toFlank && k < best.cellKey)
          ) {
            best = {
              byBackyard,
              toFlank,
              cellKey: k,
              cell: { col: e.cell.col, row: e.cell.row },
            };
          }
        }
        flankTarget = best ? { cellKey: best.cellKey, cell: best.cell } : null;
      }
    } else {
      // 无目视：直接扑向蓝方后花园格 B7（若其已被清空则直接突入；若仍有守军则先接战）
      flankTarget = { cellKey: FLANK_TARGET_KEY, cell: FLANK_TARGET };
    }
    // 破口：若穿插单位已贴近某个蓝方后花园格，且该格上没有探明敌军（相邻格内有敌人必被探明，
    // 故“未探明”即“空”），直接以突围（无视 ZOC、速度 +1）进入后花园，立刻判胜。
    const detectedCellSet = new Set<CellKey>(detectedEnemies.map((e) => coordToKey(e.cell)));
    for (const f of flankUnits) {
      let entry: Coord | null = null;
      let entryKey: CellKey | null = null;
      for (const c of BLUE_BACKYARD) {
        if (chebyshev(f.cell, c) > 1) continue;
        const k = coordToKey(c);
        if (detectedCellSet.has(k)) continue;
        entry = { col: c.col, row: c.row };
        entryKey = k;
        break;
      }
      if (entry && entryKey) {
        const o = f.order;
        if (!(o && o.status === 'active' && o.kind === 'breakout' && o.targetKey === entryKey)) {
          addPlanned(planned, 'breakout', entry, f.id);
          assigned.add(f.id);
        }
        continue;
      }
      if (flankTarget) planAttack(flankTarget.cellKey, flankTarget.cell, f);
    }
  }

  // ---- 4d) 侦察排：前出 G 线观察点（G4/G3/G5…） ----
  const usedPlatoons = new Set<string>(flankPlatoonIds);
  const scoutAssign: Array<{ unit: Unit; targetKey: CellKey }> = [];
  for (const tk of params.reconTargets) {
    if (scoutAssign.length >= params.reconCount) break;
    if (scoutAssign.some((s) => s.targetKey === tk)) continue;
    const existing = platoons.find(
      (p) =>
        !usedPlatoons.has(p.id) &&
        p.order &&
        p.order.status === 'active' &&
        p.order.kind === 'recon' &&
        p.order.targetKey === tk,
    );
    if (existing) {
      usedPlatoons.add(existing.id);
      scoutAssign.push({ unit: existing, targetKey: tk });
    }
  }
  for (const tk of params.reconTargets) {
    if (scoutAssign.length >= params.reconCount) break;
    if (scoutAssign.some((s) => s.targetKey === tk)) continue;
    const targetCell = keyToCoord(tk);
    if (!targetCell) continue;
    const candidates = sortedBy(
      platoons.filter((p) => !usedPlatoons.has(p.id)),
      (a, b) => {
        const da = chebyshev(a.cell, targetCell);
        const db = chebyshev(b.cell, targetCell);
        if (da !== db) return da - db;
        return cmpId(a, b);
      },
    );
    if (candidates.length === 0) break;
    const pick = candidates[0];
    usedPlatoons.add(pick.id);
    scoutAssign.push({ unit: pick, targetKey: tk });
  }
  for (const { unit, targetKey } of scoutAssign) {
    const targetCell = keyToCoord(targetKey);
    if (!targetCell) continue;
    const activeRecon =
      unit.order &&
      unit.order.status === 'active' &&
      unit.order.kind === 'recon' &&
      unit.order.targetKey === targetKey;
    if (activeRecon) continue;
    const atTarget = unit.cell.col === targetCell.col && unit.cell.row === targetCell.row;
    if (atTarget && unit.posture === 'recon' && (!unit.order || unit.order.status !== 'active')) {
      continue;
    }
    addPlanned(planned, 'recon', targetCell, unit.id);
    assigned.add(unit.id);
  }
  const scoutSet = new Set(scoutAssign.map((s) => s.unit.id));

  // ---- 4e) 预备队：留在基地附近；被紧急调用/已接敌则保持 ----
  const isEngagedOnEnemy = (u: Unit): boolean => {
    const o = u.order;
    return (
      !!o &&
      o.status === 'active' &&
      o.kind === 'attack' &&
      !!o.targetKey &&
      targetCellSet.has(o.targetKey)
    );
  };
  for (const b of battalions.filter((u) => reserveBnSet.has(u.id))) {
    if (assigned.has(b.id)) continue;
    if (isEngagedOnEnemy(b)) continue;
    if (chebyshev(b.cell, RED_BASE) <= 2) {
      if (!guardingInPlace(b)) addPlanned(planned, 'defend', null, b.id);
    } else {
      const post = sortedBy(RESERVE_POSTS, (a, c) => {
        const da = chebyshev(b.cell, keyToCoord(a) as Coord);
        const dc = chebyshev(b.cell, keyToCoord(c) as Coord);
        if (da !== dc) return da - dc;
        return a < c ? -1 : 1;
      })[0];
      if (!guardingAt(b, post) && !guardingInPlace(b)) {
        addPlanned(planned, 'defend', keyToCoord(post), b.id);
      }
    }
  }

  // ---- 4f) 指挥机关：原地防守，不主动冲锋 ----
  for (const h of hqs) {
    if (guardingInPlace(h)) continue;
    addPlanned(planned, 'defend', null, h.id);
  }

  // ---- 4g) 其余排：后花园周边警戒（不随主力前出） ----
  const rearGuardPosts = new Set<CellKey>(REAR_GUARD_POSTS);
  for (const p of platoons) {
    if (scoutSet.has(p.id) || flankPlatoonSet.has(p.id)) continue;
    const nearBackyard = minDistTo(p.cell, RED_BACKYARD) <= 2;
    if (nearBackyard) {
      if (!guardingInPlace(p)) addPlanned(planned, 'defend', null, p.id);
    } else {
      const post = sortedBy(REAR_GUARD_POSTS, (a, c) => {
        const da = chebyshev(p.cell, keyToCoord(a) as Coord);
        const dc = chebyshev(p.cell, keyToCoord(c) as Coord);
        if (da !== dc) return da - dc;
        return a < c ? -1 : 1;
      })[0];
      if (guardingAt(p, post) || (guardingInPlace(p) && rearGuardPosts.has(coordToKey(p.cell)))) {
        continue;
      }
      if (guardingInPlace(p)) continue;
      addPlanned(planned, 'defend', keyToCoord(post), p.id);
    }
  }

  // ---- 5) 写入订单（跳过正在后撤/已打散的单位） ----
  const specs: OrderSpec[] = [];
  for (const g of planned.values()) {
    const ids = g.unitIds.filter((id) => {
      const u = state.units[id];
      return !!u && u.side === side && u.strength > 0 && u.state === 'normal';
    });
    if (ids.length === 0) continue;
    specs.push({ kind: g.kind, target: g.target, forced: false, unitIds: ids });
  }
  if (specs.length > 0) applyOrderSpecs(state, side, specs);
}

/** 读取某难度的 AI 参数（供测试与调参脚本）。 */
export function aiParamsFor(difficulty: Difficulty): AIParams {
  return AI_PARAMS[difficulty] ?? AI_PARAMS.veteran;
}

/** 公开的固定目标（测试/调试用；均为公开信息）。 */
export const AI_FIXED_TARGETS = {
  blueBase: BLUE_BASE,
  blueBaseKey: BLUE_BASE_KEY,
  blueBackyard: BLUE_BACKYARD,
  redBase: RED_BASE,
  redBackyard: RED_BACKYARD,
  flankTarget: FLANK_TARGET_KEY,
  stageCol: STAGE_COL,
} as const;
