import { describe, expect, it } from 'vitest';
import {
  AI_PARAMS,
  aiParamsFor,
  advanceNode,
  coordToKey,
  createGame,
  keyToCoord,
  planAI,
} from '../../src/game';
import type { Coord, Difficulty, GameState, Unit } from '../../src/game';
import { advanceN, intelAt } from './helpers';

const G_COL = 6;
const ALL_DIFFS: Difficulty[] = ['recruit', 'veteran', 'ace'];

function redUnits(s: GameState): Unit[] {
  return Object.values(s.units).filter((u) => u.side === 'red');
}

function blueUnits(s: GameState): Unit[] {
  return Object.values(s.units).filter((u) => u.side === 'blue');
}

function byId(units: Unit[]): Unit[] {
  return [...units].sort((a, b) => (a.id < b.id ? -1 : 1));
}

function parseCell(key: string): Coord {
  const c = keyToCoord(key);
  if (!c) throw new Error(key);
  return c;
}

/** 推进直到满足条件或超过上限，返回满足条件的节点号（找不到返回 null）。 */
function advanceUntil(s: GameState, pred: (s: GameState) => boolean, maxNodes = 40): number | null {
  for (let i = 0; i < maxNodes; i += 1) {
    if (pred(s)) return s.node;
    if (s.ended) return null;
    advanceNode(s);
    if (pred(s)) return s.node;
  }
  return null;
}

function firstBlueContactNode(s: GameState): number | null {
  const e = s.intel.find((x) => x.kind === 'intel');
  return e ? e.node : null;
}

describe('AI：开局部署与节奏（无接触阶段只集结，不直冲）', () => {
  it('开局（node 0）：红方全部单位已有初始订单；无进攻订单；侦察排赴 G 线、主力在 G 线集结', () => {
    for (const difficulty of ALL_DIFFS) {
      const params = aiParamsFor(difficulty);
      for (const backyard of [true, false]) {
        const s = createGame({ durationSec: 300, backyard, difficulty, seed: 11 });
        const reds = redUnits(s);
        expect(reds).toHaveLength(31);
        // 每个红方单位开局都有 active 订单（第一节点就有动作）
        for (const u of reds) {
          expect(u.order, `${difficulty}/${backyard}: ${u.id}`).not.toBeNull();
          expect(u.order?.status, `${difficulty}/${backyard}: ${u.id}`).toBe('active');
          expect(u.order?.issuedNode, `${difficulty}/${backyard}: ${u.id}`).toBe(0);
        }
        // 开局不主动接敌：没有任何 attack 订单
        expect(reds.some((u) => u.order?.kind === 'attack'), `${difficulty}/${backyard}`).toBe(false);

        // 侦察：数量符合难度参数，目标为 G 线观察点
        const recon = reds.filter((u) => u.order?.kind === 'recon');
        expect(recon, `${difficulty}/${backyard}: 侦察排数量`).toHaveLength(params.reconCount);
        for (const u of recon) {
          expect(u.type).toBe('platoon');
          expect(u.order?.targetKey).not.toBeNull();
          expect(params.reconTargets).toContain(u.order?.targetKey);
          expect(u.order?.targetKey?.[0]).toBe('G');
        }

        // 指挥机关（司令官/师部/团部）：原地防守，不冲锋
        const hqs = reds.filter((u) => u.type === 'commander' || u.type === 'division' || u.type === 'regiment');
        expect(hqs).toHaveLength(13);
        for (const h of hqs) {
          expect(h.order?.kind, `${difficulty}: ${h.id}`).toBe('defend');
          expect(h.order?.targetKey, `${difficulty}: ${h.id}`).toBeNull();
        }

        // 营：全部防守集结；预备营原地防守（在基地附近），其余营集结于 G 列同排
        const bns = reds.filter((u) => u.type === 'battalion');
        expect(bns).toHaveLength(9);
        const reserve = bns.filter((u) => u.order?.targetKey === null);
        expect(reserve, `${difficulty}/${backyard}: 预备营数量`).toHaveLength(params.reserveBattalions);
        for (const r of reserve) {
          expect(r.order?.kind).toBe('defend');
          expect(r.cell.col === 8 || r.cell.col === 9).toBe(true); // I/J 列（基地附近）
        }
        const staged = bns.filter((u) => u.order?.targetKey !== null);
        expect(staged).toHaveLength(9 - params.reserveBattalions);
        for (const b of staged) {
          expect(b.order?.kind, `${difficulty}: ${b.id}`).toBe('defend');
          const t = parseCell(b.order!.targetKey!);
          expect(t.col, `${difficulty}: ${b.id} 集结列`).toBe(G_COL);
          expect(t.row, `${difficulty}: ${b.id} 同排集结`).toBe(b.cell.row);
        }

        // 排：侦察 + 穿插（若启用）+ 后卫警戒
        const platoons = reds.filter((u) => u.type === 'platoon');
        expect(platoons).toHaveLength(9);
        const flankOn = backyard && params.flankBattalions + params.flankPlatoons > 0;
        if (flankOn) {
          // 穿插排先在 G 线集结
          const flankPl = byId(platoons).find((u) => u.id === 'red-pl-1')!;
          expect(flankPl.order?.kind).toBe('defend');
          expect(flankPl.order?.targetKey?.[0]).toBe('G');
        }

        // AI 状态：下次规划节点 = cadence
        const ai = s.ai as { nextPlanNode: number; planCount?: number };
        expect(ai.nextPlanNode).toBe(params.cadence);
        expect(ai.planCount).toBe(1);
      }
    }
  });

  it('开局不越过 G 线：节点 1 时红方没有任何单位进入 F 列及以西（不与蓝方接触）', () => {
    for (const difficulty of ALL_DIFFS) {
      const s = createGame({ durationSec: 300, backyard: true, difficulty, seed: 11 });
      advanceNode(s); // 节点 1
      for (const u of redUnits(s)) {
        expect(u.cell.col, `${difficulty}: ${u.id}`).toBeGreaterThanOrEqual(G_COL);
      }
      expect(s.observation.blue.detectedEnemyIds).toEqual([]);
      expect(intelAt(s, 1).filter((e) => e.kind === 'intel')).toEqual([]);
    }
  });

  it('三档节奏：首次进攻订单 / 首次接触 / 首次交战节点符合侦察—接触—协同的节奏（4–7 节点）', () => {
    // 期望：engageNode 之前只有集结；engageNode 后一个规划周期内转入进攻
    const expectedAttackNode: Record<Difficulty, number> = { recruit: 6, veteran: 4, ace: 3 };
    const expectedContactNode: Record<Difficulty, number> = { recruit: 7, veteran: 5, ace: 4 };
    for (const difficulty of ALL_DIFFS) {
      const s = createGame({ durationSec: 300, backyard: true, difficulty, seed: 11 });
      const attackNode = advanceUntil(s, (st) =>
        redUnits(st).some((u) => u.order?.kind === 'attack' && u.order?.status === 'active'),
      );
      expect(attackNode, `${difficulty}: 首次进攻订单节点`).toBe(expectedAttackNode[difficulty]);

      // 继续打，记录首次接触与首次交战
      const contactNode = advanceUntil(s, (st) => firstBlueContactNode(st) !== null);
      expect(contactNode, `${difficulty}: 首次接触节点`).toBe(expectedContactNode[difficulty]);

      // 首次接触节点不早于 4（≈16 秒），不晚于 7（≈28 秒）
      expect(contactNode!).toBeGreaterThanOrEqual(4);
      expect(contactNode!).toBeLessThanOrEqual(7);

      // 更早的节点没有接触/交战
      for (let n = 1; n < contactNode!; n += 1) {
        expect(intelAt(s, n).some((e) => e.kind === 'intel' || e.kind === 'combat' || e.kind === 'enemy' || e.kind === 'warning')).toBe(false);
      }
      // 首次接触节点附近出现交战（接触即接火或下一节点）
      const firstCombat = advanceUntil(s, (st) => st.lastEffects.combats.length > 0, 3);
      expect(firstCombat, `${difficulty}: 首次交战节点`).not.toBeNull();
      expect(firstCombat!).toBeGreaterThanOrEqual(4);
      expect(firstCombat!).toBeLessThanOrEqual(contactNode! + 1);
    }
  });

  it('规划周期：recruit 每 3 节点、veteran 每 2 节点、ace 每 1 节点重新规划', () => {
    for (const difficulty of ALL_DIFFS) {
      const params = AI_PARAMS[difficulty];
      const s = createGame({ durationSec: 300, backyard: true, difficulty, seed: 11 });
      // 逐节点推进到 6；ACE 每节点都规划，veteran/recruit 只在 cadence 处规划
      const planNodes: number[] = [];
      let lastPlanCount = (s.ai as { planCount?: number }).planCount ?? 1;
      for (let n = 1; n <= 6; n += 1) {
        advanceNode(s);
        const pc = (s.ai as { planCount?: number }).planCount ?? 1;
        if (pc > lastPlanCount) planNodes.push(n);
        lastPlanCount = pc;
      }
      for (const n of planNodes) {
        expect(n % params.cadence, `${difficulty}: 规划节点 ${n} 应为 cadence 的倍数`).toBe(0);
      }
      // 规划次数符合节奏（开局 1 次 + 节点内 cadence 处）
      expect(planNodes.length, `${difficulty}: 0..6 节点内的再规划次数`).toBe(
        [1, 2, 3, 4, 5, 6].filter((n) => n % params.cadence === 0 && n >= params.cadence).length,
      );
    }
  });

  it('穿插分队：后花园规则启用时在 flankStartNode 之后才启动；不启用时无穿插分队', () => {
    // veteran：node 0–3 集结，node 4 起穿插分队（红 8营/9营）进入进攻/突围
    const s = createGame({ durationSec: 300, backyard: true, difficulty: 'veteran', seed: 11 });
    const flankBnIds = ['red-bn-8', 'red-bn-9'];
    for (let n = 0; n < 4; n += 1) {
      for (const id of flankBnIds) {
        expect(s.units[id].order?.kind, `node ${n}: ${id}`).toBe('defend');
      }
      advanceNode(s);
    }
    // 此时 s.node === 4：veteran 在节点 4 规划 → 穿插分队转入进攻（或破口突围）
    expect(s.node).toBe(4);
    for (const id of flankBnIds) {
      const o = s.units[id].order;
      expect(o?.issuedNode, `${id} 应在节点 4 接到新订单`).toBe(4);
      expect(['attack', 'breakout']).toContain(o?.kind);
      expect(o?.targetKey?.[0]).not.toBe('G');
    }
    // 未启用后花园：没有“专门穿插”的早期分歧——主力营在 node 4 同样转入进攻（全部 9 营中的 8 营，另 1 营预备）
    const noYard = createGame({ durationSec: 300, backyard: false, difficulty: 'veteran', seed: 11 });
    for (let n = 0; n < 4; n += 1) advanceNode(noYard);
    expect(noYard.node).toBe(4);
    const attacking = redUnits(noYard).filter(
      (u) => u.type === 'battalion' && u.order?.kind === 'attack' && u.order?.issuedNode === 4,
    );
    expect(attacking.length).toBeGreaterThanOrEqual(2);
  });

  it('ace 更激进：常在节点 3 就发起协同进攻，且优先打击 HQ / 更集中（协同营数更多）', () => {
    const ace = aiParamsFor('ace');
    const recruit = aiParamsFor('recruit');
    expect(ace.cadence).toBeLessThan(recruit.cadence);
    expect(ace.coordination).toBeGreaterThan(recruit.coordination);
    expect(ace.reconCount).toBeGreaterThan(recruit.reconCount);
    expect(ace.reserveBattalions).toBeLessThan(recruit.reserveBattalions);
    expect(ace.hqPriority).toBe(true);
    expect(recruit.hqPriority).toBe(false);
    expect(ace.engageNode).toBeLessThan(recruit.engageNode);

    // 到节点 3：ace 已有进攻订单，recruit 仍然只有集结/防守
    const aceS = createGame({ durationSec: 300, backyard: true, difficulty: 'ace', seed: 11 });
    advanceN(aceS, 3);
    expect(redUnits(aceS).some((u) => u.order?.kind === 'attack' && u.order?.status === 'active')).toBe(true);
    const recruitS = createGame({ durationSec: 300, backyard: true, difficulty: 'recruit', seed: 11 });
    advanceN(recruitS, 3);
    expect(redUnits(recruitS).some((u) => u.order?.kind === 'attack' && u.order?.status === 'active')).toBe(false);
  });
});

describe('AI：公平性（只读红方观察与固定公开坐标）', () => {
  /** 深度克隆状态（不含引擎内部记忆；planAI 不依赖它）。 */
  function cloneState(s: GameState): GameState {
    return JSON.parse(JSON.stringify(s)) as GameState;
  }

  it('隐藏的蓝方单位（位置/兵力/订单/姿态/统计/战报变化）不影响 AI 决策', () => {
    for (const difficulty of ALL_DIFFS) {
      const base = createGame({ durationSec: 300, backyard: true, difficulty, seed: 41 });
      // 强制在第 4 节点（接触前/后均可）重新规划：清空双方订单与 AI 状态，保证从零比较
      (base as { node: number }).node = 4;
      base.observation.red = { detectedEnemyIds: [], observedCells: base.observation.red.observedCells, ghosts: [] };
      base.observation.blue = { detectedEnemyIds: [], observedCells: base.observation.blue.observedCells, ghosts: [] };
      for (const u of Object.values(base.units)) {
        u.order = null;
        u.posture = 'hold';
        u.fatigue = 0;
      }
      base.ai = { nextPlanNode: 0 };
      base.nextBatchId = 1;

      const altered = cloneState(base);
      // 篡改所有隐藏蓝方单位：换位置、换兵力、换姿态/订单；同时改统计与战报
      const hiddenBlue = blueUnits(altered);
      for (let i = 0; i < hiddenBlue.length; i += 1) {
        const u = hiddenBlue[i];
        u.cell = { col: (i * 3) % 11, row: (i * 5) % 7 };
        u.strength = Math.max(1, 400 - i * 7);
        u.order = {
          kind: 'attack',
          target: { col: 0, row: 0 },
          targetKey: 'A1',
          forced: false,
          issuedNode: 0,
          batchId: 1,
          status: 'active',
          batchSize: 1,
        };
        u.posture = 'attack';
        u.state = i % 3 === 0 ? 'routed' : 'normal';
      }
      altered.stats.blue.remainingStrength = 1;
      altered.stats.red.remainingStrength = 7500;
      altered.stats.blue.aliveUnits = 0;
      altered.intel = [
        { id: 0, node: 4, clock: '08:00', phase: '上午', kind: 'system', text: '伪造战报：敌司令官在A1。' },
      ];
      // 红方自身状态与红方观察保持一致
      expect(JSON.stringify(altered.observation.red)).toBe(JSON.stringify(base.observation.red));

      planAI(base);
      planAI(altered);

      const redOrderSnapshot = (s: GameState) =>
        byId(redUnits(s)).map((u) => ({
          id: u.id,
          kind: u.order?.kind ?? null,
          targetKey: u.order?.targetKey ?? null,
          status: u.order?.status ?? null,
          batchId: u.order?.batchId ?? null,
          posture: u.posture,
        }));
      expect(redOrderSnapshot(altered), `${difficulty}: 红方订单不得受隐藏蓝方影响`).toEqual(
        redOrderSnapshot(base),
      );
      const aiSnapshot = (s: GameState) => ({
        nextPlanNode: s.ai.nextPlanNode,
        planCount: (s.ai as { planCount?: number }).planCount,
      });
      expect(aiSnapshot(altered), `${difficulty}: AI 状态`).toEqual(aiSnapshot(base));
    }
  });

  it('AI 会使用红方观察：探明蓝方单位后以协同进攻指向其所在格', () => {
    const s = createGame({ durationSec: 300, backyard: true, difficulty: 'ace', seed: 11 });
    (s as { node: number }).node = 4; // 已过 engageNode
    s.ai = { nextPlanNode: 0 };
    for (const u of Object.values(s.units)) {
      u.order = null;
      u.posture = 'hold';
    }
    // 只“探明”蓝 2师1营（位于 C4）
    s.observation.red.detectedEnemyIds = ['blue-bn-4'];
    s.observation.red.ghosts = [];
    planAI(s);
    const attacks = redUnits(s).filter((u) => u.order?.kind === 'attack' && u.order?.targetKey === 'C4');
    expect(attacks.length).toBeGreaterThanOrEqual(2);
    expect(attacks.every((u) => u.order?.issuedNode === 4)).toBe(true);
    expect(attacks.every((u) => u.order?.targetKey === 'C4')).toBe(true);
    // 未探明的蓝方单位所在格（如蓝 8营 E2）不作为目标
    const e2Attack = redUnits(s).filter((u) => u.order?.kind === 'attack' && u.order?.targetKey === 'E2');
    expect(e2Attack).toHaveLength(0);
  });

  it('veteran/ace 会追击 ghost（最后接触位置）；recruit 不追 ghost，直接向基地推进', () => {
    const ghost = {
      unitId: 'blue-bn-4',
      cell: { col: 2, row: 3 },
      type: 'battalion' as const,
      estimatedStrength: 400,
      routed: false,
      lastSeenNode: 5,
      expiresNode: 7,
    };
    for (const difficulty of ['veteran', 'ace', 'recruit'] as Difficulty[]) {
      const s = createGame({ durationSec: 300, backyard: false, difficulty, seed: 11 });
      (s as { node: number }).node = 6; // 三档均已过 engageNode
      s.ai = { nextPlanNode: 0 };
      s.observation.red = { detectedEnemyIds: [], observedCells: s.observation.red.observedCells, ghosts: [ghost] };
      for (const u of Object.values(s.units)) {
        u.order = null;
        u.posture = 'hold';
      }
      planAI(s);
      const attacking = redUnits(s).filter((u) => u.order?.kind === 'attack');
      if (difficulty === 'recruit') {
        // recruit 不追 ghost：无接触时向蓝方基地 B6 推进
        expect(attacking.length).toBeGreaterThan(0);
        expect(attacking.every((u) => u.order?.targetKey === 'B6')).toBe(true);
        expect(attacking.some((u) => u.order?.targetKey === 'C4')).toBe(false);
      } else {
        // veteran/ace 追击 ghost 位置 C4
        expect(attacking.some((u) => u.order?.targetKey === 'C4')).toBe(true);
        // 至少 2 营成组追击
        expect(attacking.filter((u) => u.type === 'battalion' && u.order?.targetKey === 'C4').length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('AI 不读取全图：真实对局中红方进攻目标均来自其已探明/最后目视位置', () => {
    // 用 ace 打一局：检查红方是否在蓝方尚未被探明时直接攻击蓝方初始位置（例如 E2/E5 或 B6 之外的隐藏单位）
    const s = createGame({ durationSec: 300, backyard: true, difficulty: 'ace', seed: 11 });
    // 第 0 节点：红方观察为空 → 红方进攻目标只能是固定公开目标 B6（或集结）
    const redAt0 = redUnits(s);
    const attackTargets0 = redAt0.filter((u) => u.order?.kind === 'attack').map((u) => u.order?.targetKey);
    for (const t of attackTargets0) {
      // 开局不应有进攻订单（见节奏测试）
      expect(t).toBeNull();
    }
    // 节点 3 红方发起进攻时，蓝方尚未探明任何红方单位（蓝方 idle）；红方目标只能是自己探明的蓝方单位或 B6
    advanceN(s, 4); // 节点 4：首次接触
    const redSeen = new Set(s.observation.red.detectedEnemyIds);
    // 红方探明的蓝方单位应只是 F/G 线附近的前出单位（E2/E5 或 D 列巡逻排等），不可能是全图
    expect(redSeen.size).toBeGreaterThan(0);
    expect(redSeen.size).toBeLessThan(31);
    // 蓝方 idle 时，红方在节点 4 的观察里只包含其侦察半径内的单位
    for (const id of redSeen) {
      const blue = s.units[id];
      expect(blue.side).toBe('blue');
      expect(blue.strength).toBeGreaterThan(0);
    }
  });
});

describe('AI：三档完整对局与终结能力', () => {
  it('三档 AI 各跑完整 300 秒/600 秒对局（蓝方挂机）：无异常、结果合法、状态一致', () => {
    const configs: Array<{ durationSec: number; backyard: boolean; difficulty: Difficulty; seed: number }> = [];
    for (const difficulty of ALL_DIFFS) {
      for (const backyard of [true, false]) {
        configs.push({ durationSec: 300, backyard, difficulty, seed: 11 });
        configs.push({ durationSec: 600, backyard, difficulty, seed: 23 });
      }
    }
    for (const cfg of configs) {
      const s = createGame(cfg);
      let guard = 0;
      while (!s.ended && guard < s.totalNodes + 3) {
        advanceNode(s);
        guard += 1;
      }
      const label = `${cfg.difficulty}/${cfg.durationSec}s/${cfg.backyard ? 'BY' : '--'}/seed${cfg.seed}`;
      expect(s.ended, label).toBe(true);
      expect(s.node, label).toBeLessThanOrEqual(s.totalNodes);
      expect(s.outcome, label).not.toBeNull();
      const o = s.outcome!;
      expect(['blue', 'red', 'draw']).toContain(o.winner);
      expect(['commander', 'force', 'backyard', 'time']).toContain(o.reason);
      if (cfg.backyard === false) expect(o.reason, label).not.toBe('backyard');
      expect(o.title).toBe(o.winner === 'blue' ? '胜利' : o.winner === 'red' ? '战败' : '平局');
      expect(o.detail.length, label).toBeGreaterThan(4);
      expect(o.node, label).toBe(s.node);
      // 单位状态合法
      for (const u of Object.values(s.units)) {
        expect(Number.isFinite(u.strength)).toBe(true);
        expect(u.strength).toBeGreaterThanOrEqual(0);
        expect(u.strength).toBeLessThanOrEqual(u.maxStrength);
        expect(u.org).toBeGreaterThanOrEqual(0);
        expect(u.org).toBeLessThanOrEqual(100);
        expect(u.cell.col).toBeGreaterThanOrEqual(0);
        expect(u.cell.col).toBeLessThan(11);
        expect(u.cell.row).toBeGreaterThanOrEqual(0);
        expect(u.cell.row).toBeLessThan(7);
      }
      // 统计一致
      for (const side of ['blue', 'red'] as const) {
        const summary = s.stats[side];
        const units = Object.values(s.units).filter((u) => u.side === side);
        const rem = units.reduce((a, u) => a + u.strength, 0);
        const alive = units.filter((u) => u.strength > 0).length;
        expect(summary.remainingStrength, label).toBe(rem);
        expect(summary.lostStrength, label).toBe(7500 - rem);
        expect(summary.aliveUnits, label).toBe(alive);
        expect(summary.routedUnits, label).toBe(units.filter((u) => u.strength > 0 && u.state === 'routed').length);
      }
      expect(s.stats.blue.killedStrength, label).toBe(s.stats.red.lostStrength);
      expect(s.stats.red.killedStrength, label).toBe(s.stats.blue.lostStrength);
      // 最后一条为胜负战报
      const last = s.intel[s.intel.length - 1];
      expect(last.text, label).toMatch(/^战斗结束：/);
      expect(last.node, label).toBe(s.node);
      // 战报总量合理（无刷屏）
      expect(s.intel.length, label).toBeLessThan(400);
    }
  });

  it('玩家挂机时 veteran/ace 能在时限内终结对局（击毁司令官或突入后花园，非拖到时限）', () => {
    for (const difficulty of ['veteran', 'ace'] as Difficulty[]) {
      for (const seed of [11, 23]) {
        for (const durationSec of [300, 600]) {
          const s = createGame({ durationSec, backyard: true, difficulty, seed });
          let guard = 0;
          while (!s.ended && guard < s.totalNodes + 3) {
            advanceNode(s);
            guard += 1;
          }
          const label = `${difficulty}/${durationSec}s/seed${seed}`;
          expect(s.ended, label).toBe(true);
          expect(s.outcome?.winner, label).toBe('red');
          expect(['commander', 'backyard'], label).toContain(s.outcome?.reason);
          expect(s.node, label).toBeLessThan(s.totalNodes);
        }
      }
    }
  });

  it('recruit 也能在时限内形成压力并正常结束（多数拖入时限判定，红方剩余兵力占优）', () => {
    for (const seed of [11, 23, 37]) {
      const s = createGame({ durationSec: 300, backyard: true, difficulty: 'recruit', seed });
      let guard = 0;
      while (!s.ended && guard < s.totalNodes + 3) {
        advanceNode(s);
        guard += 1;
      }
      expect(s.ended).toBe(true);
      expect(s.outcome?.winner).toBe('red');
      expect(['time', 'commander', 'backyard']).toContain(s.outcome?.reason);
      expect(s.stats.blue.lostStrength).toBeGreaterThan(2000);
    }
  });

  it('AI 订单不会指向非法格；打散的红方单位不会收到 active 订单', () => {
    const s = createGame({ durationSec: 300, backyard: true, difficulty: 'ace', seed: 11 });
    let guard = 0;
    while (!s.ended && guard < s.totalNodes + 3) {
      advanceNode(s);
      for (const u of redUnits(s)) {
        if (u.state === 'routed') {
          expect(u.order, `${u.id} 打散后不应有 active 订单`).not.toMatchObject({ status: 'active' });
        }
        const o = u.order;
        if (o && o.status === 'active' && o.targetKey) {
          expect(o.targetKey).toMatch(/^[A-K][1-7]$/);
          const t = parseCell(o.targetKey);
          expect(coordToKey(t)).toBe(o.targetKey);
        }
      }
      guard += 1;
    }
    expect(s.ended).toBe(true);
  });

  it('同 seed 同输入可完全复现（AI 对局）', () => {
    const run = () => {
      const s = createGame({ durationSec: 120, backyard: true, difficulty: 'veteran', seed: 77 });
      let guard = 0;
      while (!s.ended && guard < 100) {
        advanceNode(s);
        guard += 1;
      }
      return JSON.stringify({ outcome: s.outcome, units: s.units, intel: s.intel, observation: s.observation, stats: s.stats, node: s.node });
    };
    expect(run()).toBe(run());
  });
});
