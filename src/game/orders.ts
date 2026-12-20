/**
 * 战争模拟器 · 订单应用 / 预览 / 目标解析
 *
 * parser 负责“文本 → 结构化子句”，本文件负责：
 *   - 过滤已歼灭 / 打散单位，自动选定进攻目标，生成预览与中文摘要
 *   - 把订单写入单位（玩家 submit 与 AI 共用同一套 applyOrderSpecs）
 *
 * 依赖：scenario.ts、parser.ts；不依赖 engine.ts / ai.ts（避免循环依赖）。
 */
import type {
  CellKey,
  CommandError,
  CommandItem,
  CommandPreview,
  Coord,
  GameState,
  OrderKind,
  Side,
  SubmitResult,
  Unit,
} from './types';
import {
  baseOf,
  chebyshev,
  coordToKey,
  enemyOf,
  keyToCoord,
  ORDER_LABEL,
  postAt,
} from './scenario';
import { parseCommand } from './parser';

/** 玩家向引擎提交命令的结果：在契约 SubmitResult 基础上附带 accepted（被接受订单的单位 id）。 */
export type SubmitResultWithAccepted = SubmitResult & { accepted: string[] };

/** 订单规格：预览 / AI 都产出它，再经 applyOrderSpecs 写入单位。 */
export interface OrderSpec {
  kind: OrderKind;
  target: Coord | null;
  forced: boolean;
  unitIds: string[];
}

// ---------------------------------------------------------------------------
// 中文摘要与提示
// ---------------------------------------------------------------------------

function actionLabel(kind: OrderKind): string {
  return ORDER_LABEL[kind];
}

function buildSummary(
  selectorDisplay: string,
  kind: OrderKind,
  targetKey: CellKey | null,
  targetSource: 'explicit' | 'auto' | 'base' | 'none',
  forced: boolean,
): string {
  const label = actionLabel(kind);
  let action: string;
  if (kind === 'rally') {
    action = label;
  } else if (kind === 'defend' && !targetKey) {
    action = '防守（原地）';
  } else if (kind === 'hold' && !targetKey) {
    action = '待命（原地）';
  } else if (targetKey) {
    const post = postAt(keyToCoord(targetKey) ?? { col: -1, row: -1 });
    const targetLabel = post ? `${post.name}（${targetKey}区）` : `${targetKey}区`;
    if (targetSource === 'base') action = `${label}（基地 ${targetKey}区）`;
    else if (targetSource === 'auto') action = `${label} ${targetLabel}（自动选定）`;
    else action = `${label} ${targetLabel}`;
  } else {
    action = label;
  }
  return `${selectorDisplay} → ${action}${forced ? '（强行军）' : ''}`;
}

function uniqPush(list: string[], seen: Set<string>, text: string): void {
  if (!seen.has(text)) {
    seen.add(text);
    list.push(text);
  }
}

// ---------------------------------------------------------------------------
// 预览
// ---------------------------------------------------------------------------

function endedPreview(): CommandPreview {
  return {
    ok: false,
    items: [],
    errors: [{ index: 0, clause: '', message: '战斗已结束，无法下达命令。' }],
    warnings: [],
  };
}

/** 找到距所选单位最近的当前探明敌人所在格（自动进攻目标）。 */
export function resolveAutoTarget(
  state: GameState,
  side: Side,
  unitIds: string[],
): { cell: Coord; targetId: string } | null {
  const own = unitIds
    .map((id) => state.units[id])
    .filter((u): u is Unit => Boolean(u) && u.strength > 0);
  if (own.length === 0) return null;
  const detectedIds = state.observation[side].detectedEnemyIds;
  const enemySide = enemyOf(side);
  let best: { dist: number; cell: Coord; key: string; targetId: string } | null = null;
  for (const id of detectedIds) {
    const enemy = state.units[id];
    if (!enemy || enemy.side !== enemySide || enemy.strength <= 0) continue;
    let dist = Infinity;
    for (const u of own) {
      const d = chebyshev(u.cell, enemy.cell);
      if (d < dist) dist = d;
    }
    const key = coordToKey(enemy.cell);
    if (
      best === null ||
      dist < best.dist ||
      (dist === best.dist && (key < best.key || (key === best.key && id < best.targetId)))
    ) {
      best = { dist, cell: { col: enemy.cell.col, row: enemy.cell.row }, key, targetId: id };
    }
  }
  return best ? { cell: best.cell, targetId: best.targetId } : null;
}

/**
 * 解析并校验整段命令文本，生成预览（不修改 state）。
 * 玩家的唯一入口是蓝方；side 参数供测试/内部复用。
 */
export function previewCommand(state: GameState, text: string): CommandPreview {
  if (state.ended) return endedPreview();
  return previewForSide(state, text, 'blue');
}

/** 生成某方的命令预览（不修改 state）。 */
export function previewForSide(state: GameState, text: string, side: Side): CommandPreview {
  if (state.ended) return endedPreview();
  const parsed = parseCommand(state, text, side);
  if (parsed.empty) {
    return {
      ok: false,
      items: [],
      errors: [{ index: 0, clause: '', message: '未输入命令，例如：2师3营进攻A5区。' }],
      warnings: [],
    };
  }

  const items: CommandItem[] = [];
  const errors: CommandError[] = [];
  const warnings: string[] = [];
  const warningSeen = new Set<string>();
  const detectedIds = state.observation[side].detectedEnemyIds;
  const detectedCells = new Set<CellKey>();
  for (const id of detectedIds) {
    const e = state.units[id];
    if (e && e.strength > 0) detectedCells.add(coordToKey(e.cell));
  }

  for (const pc of parsed.clauses) {
    if (pc.errors.length > 0) {
      for (const message of pc.errors) {
        errors.push({ index: pc.index, clause: pc.clause, message });
      }
      continue;
    }
    const kind = pc.kind as OrderKind; // 无错误时必有行动

    const itemWarnings: string[] = [];

    // 1. 过滤已歼灭单位
    const selected = pc.selectorUnitIds
      .map((id) => state.units[id])
      .filter((u): u is Unit => Boolean(u) && u.side === side);
    const dead = selected.filter((u) => u.strength <= 0);
    let alive = selected.filter((u) => u.strength > 0);
    if (alive.length === 0) {
      errors.push({ index: pc.index, clause: pc.clause, message: '该部队已无可用单位。' });
      continue;
    }
    if (dead.length > 0) {
      const names = Array.from(new Set(dead.map((u) => u.name)));
      uniqPush(itemWarnings, new Set(), `已忽略已歼灭单位：${names.join('、')}。`);
    }

    // 2. 打散单位处理
    let skippedRouted: string[] = [];
    if (kind !== 'rally') {
      const routed = alive.filter((u) => u.state === 'routed');
      const normal = alive.filter((u) => u.state !== 'routed');
      if (normal.length === 0) {
        errors.push({ index: pc.index, clause: pc.clause, message: '所选部队已打散，需先令其收拢。' });
        continue;
      }
      if (routed.length > 0) {
        skippedRouted = routed.map((u) => u.name);
        uniqPush(
          itemWarnings,
          new Set(),
          `已跳过打散单位：${skippedRouted.join('、')}（需先令其收拢）。`,
        );
      }
      alive = normal;
    }

    // 3. 解析目标
    let target: Coord | null = null;
    let targetKey: CellKey | null = null;
    let targetSource: 'explicit' | 'auto' | 'base' | 'none' = pc.targetSource;

    if (kind === 'rally') {
      target = null;
      targetKey = null;
      targetSource = 'none';
    } else if (pc.target) {
      target = { col: pc.target.col, row: pc.target.row };
      targetKey = coordToKey(target);
      targetSource = 'explicit';
    } else if (pc.targetSource === 'auto') {
      const auto = resolveAutoTarget(state, side, alive.map((u) => u.id));
      if (!auto) {
        errors.push({
          index: pc.index,
          clause: pc.clause,
          message: '当前未发现敌军，无法自动选定进攻目标，请指定目标区域，例如：2师3营进攻A5区。',
        });
        continue;
      }
      target = auto.cell;
      targetKey = coordToKey(auto.cell);
      targetSource = 'auto';
    } else if (pc.targetSource === 'base') {
      target = baseOf(side);
      targetKey = coordToKey(target);
      targetSource = 'base';
    } else {
      target = null;
      targetKey = null;
      targetSource = 'none';
    }

    // 4. 提示（不阻止下达）
    if (pc.forced) {
      uniqPush(
        itemWarnings,
        new Set(),
        '强行军：本节点机动 +1；发生移动后疲惫 2 节点，战力 ×0.65。',
      );
    }
    if (target && kind !== 'rally') {
      const bonus = (kind === 'breakout' ? 1 : 0) + (pc.forced ? 1 : 0);
      const beyond = alive.some((u) => chebyshev(u.cell, target as Coord) > u.speed + bonus);
      if (beyond) {
        uniqPush(itemWarnings, new Set(), '目标超出 1 节点机动范围，需分多个节点到达。');
      }
      if (kind !== 'attack' && detectedCells.has(coordToKey(target))) {
        uniqPush(
          itemWarnings,
          new Set(),
          '目标区域有敌军据守，部队将接近接战；歼灭敌军请使用“进攻”。',
        );
      }
    }

    // 5. 摘要与 item
    const selectorDisplay = pc.selectorTokens.join('、');
    const summary = buildSummary(selectorDisplay, kind, targetKey, targetSource, pc.forced);
    const unitIds = alive.map((u) => u.id);
    const unitNames = alive.map((u) => u.name);
    const item: CommandItem = {
      index: pc.index,
      clause: pc.clause,
      kind,
      target,
      targetKey,
      targetSource,
      forced: pc.forced,
      unitIds,
      unitNames,
      selectorText: [...pc.selectorTokens],
      skippedRouted,
      warnings: itemWarnings,
      summary,
    };
    items.push(item);
    for (const w of itemWarnings) uniqPush(warnings, warningSeen, w);
  }

  return { ok: errors.length === 0, items, errors, warnings };
}

// ---------------------------------------------------------------------------
// 订单应用
// ---------------------------------------------------------------------------

/**
 * 把若干订单规格写入单位（立即生效；移动/交战在下一节点执行）。
 * - 已歼灭单位忽略；非 rally 订单跳过打散单位；已打散单位只能接 rally。
 * - 覆盖旧订单时把旧 active 订单标记为 cancelled。
 * - 每个规格一个 batchId，batchSize = 实际被下达的单位数。
 * 返回实际被下达订单的单位 id（按规格与 unitIds 顺序）。
 */
export function applyOrderSpecs(state: GameState, side: Side, specs: OrderSpec[]): string[] {
  const accepted: string[] = [];
  for (const spec of specs) {
    const targets: Unit[] = [];
    for (const id of spec.unitIds) {
      const u = state.units[id];
      if (!u || u.side !== side || u.strength <= 0) continue;
      if (u.state === 'routed' && spec.kind !== 'rally') continue;
      targets.push(u);
    }
    // 去重，保留最后一次出现顺序
    const seen = new Set<string>();
    const unique: Unit[] = [];
    for (let i = targets.length - 1; i >= 0; i -= 1) {
      const u = targets[i];
      if (!seen.has(u.id)) {
        seen.add(u.id);
        unique.push(u);
      }
    }
    unique.reverse();
    if (unique.length === 0) continue;

    const batchId = state.nextBatchId;
    state.nextBatchId += 1;
    for (const u of unique) {
      if (u.order && u.order.status === 'active') u.order.status = 'cancelled';
      const target = spec.kind === 'rally' ? null : spec.target;
      const tc: Coord | null = target ? { col: target.col, row: target.row } : null;
      u.order = {
        kind: spec.kind,
        target: tc,
        targetKey: tc ? coordToKey(tc) : null,
        forced: spec.forced,
        issuedNode: state.node,
        batchId,
        status: 'active',
        batchSize: unique.length,
      };
      u.posture = spec.kind;
      accepted.push(u.id);
    }
  }
  return accepted;
}

/** 把预览中的 item 转为订单规格。 */
export function specsFromItems(items: CommandItem[]): OrderSpec[] {
  return items.map((item) => ({
    kind: item.kind,
    target: item.target,
    forced: item.forced,
    unitIds: item.unitIds,
  }));
}

/**
 * 执行命令（内部实现；对外由 engine.ts 的 submitCommand 暴露）。
 * 预览有任何错误 → 原子拒绝，不修改 state。
 */
export function executeCommand(state: GameState, text: string): SubmitResultWithAccepted {
  if (state.ended) {
    return {
      ok: false,
      items: [],
      errors: [{ index: 0, clause: '', message: '战斗已结束，无法下达命令。' }],
      warnings: [],
      message: '战斗已结束，无法下达命令。',
      accepted: [],
    };
  }
  const preview = previewForSide(state, text, 'blue');
  if (!preview.ok) {
    const first = preview.errors[0]?.message ?? '命令有误。';
    const message =
      preview.errors.length > 1
        ? `命令未下达（${preview.errors.length} 处错误）：${first}`
        : `命令未下达：${first}`;
    return { ...preview, message, accepted: [] };
  }

  const accepted = applyOrderSpecs(state, 'blue', specsFromItems(preview.items));
  let message: string;
  if (preview.items.length === 1 && preview.items[0]) {
    message = `命令已下达：${preview.items[0].summary}。`;
  } else {
    const unitCount = new Set(accepted).size;
    message = `已下达 ${preview.items.length} 条命令，涉及 ${unitCount} 个单位。`;
  }
  return { ...preview, message, accepted };
}

// ---------------------------------------------------------------------------
// 供 UI / 测试使用的辅助（不修改 state）
// ---------------------------------------------------------------------------

/** 读取某单位订单状态的中文描述（已完成/取消/进行中）。 */
export function describeOrderStatus(unit: Unit): string {
  const order = unit.order;
  if (!order) return '无订单';
  const label = actionLabel(order.kind);
  if (order.status === 'active') return `${label}（进行中）`;
  if (order.status === 'completed') return `${label}（已完成）`;
  return `${label}（已取消）`;
}

/** 给定坐标是否在地图内（供外部校验）。 */
export function isCellKey(key: string): boolean {
  return keyToCoord(key) !== null;
}

/** 单位是否处于可接非收拢订单的状态。 */
export function canReceiveOrder(unit: Unit, kind: OrderKind): boolean {
  return unit.strength > 0 && (unit.state === 'normal' || kind === 'rally');
}
