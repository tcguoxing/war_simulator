import { describe, expect, it } from 'vitest';
import { POSTURE_IN, POSTURE_OUT, estimateStrength, mulberry32 } from '../../src/game';
import type { GameState, Posture } from '../../src/game';
import { advanceNode, intelAt, isolate, put, quietState, submitOk } from './helpers';

const BASE_SEED = 123;

function fresh(seed = BASE_SEED): GameState {
  return quietState({ seed });
}

/** 与引擎一致的伤害公式（单次攻击）。 */
function expectedCasualties(
  attacker: {
    strength: number;
    attackFactor: number;
    posture: Posture;
    org: number;
    fatigue: number;
    chain: number;
  },
  target: { posture: Posture; fatigue: number; chainAlive: boolean; routed: boolean },
  rng: number,
): number {
  const power =
    attacker.strength *
    attacker.attackFactor *
    POSTURE_OUT[attacker.posture] *
    (0.45 + 0.55 * (attacker.org / 100)) *
    (attacker.fatigue > 0 ? 0.65 : 1) *
    attacker.chain *
    rng;
  const mitigation =
    POSTURE_IN[target.posture] *
    (target.fatigue > 0 ? 0.65 : 1) *
    (target.chainAlive ? 1 : 1.15) *
    (target.routed ? 1.15 : 1);
  return Math.max(1, Math.round(power * 0.11 * mitigation));
}

function expectedOrgLoss(casualties: number, targetMax: number): number {
  return Math.round((4 + 42 * (casualties / Math.max(40, targetMax))) * 10) / 10;
}

/** 随机系数 rng(0.88..1.12)：第 1 次/第 2 次抽取（与引擎 nextRandom 序列一致）。 */
function rngPair(seed = BASE_SEED): [number, number] {
  const g = mulberry32(seed);
  return [0.88 + 0.24 * g(), 0.88 + 0.24 * g()];
}

function rngOne(seed = BASE_SEED): number {
  return 0.88 + 0.24 * mulberry32(seed)();
}

/** 给红方单位注入一个 active 收拢订单（收拢中的打散单位原地不动、可被攻击）。 */
function forceRally(s: GameState, unitId: string): void {
  const u = s.units[unitId];
  u.state = 'routed';
  u.posture = 'rally';
  u.order = {
    kind: 'rally',
    target: null,
    targetKey: null,
    forced: false,
    issuedNode: 0,
    batchId: 999,
    status: 'active',
    batchSize: 1,
  };
}

/**
 * 标准 1v1 场景：蓝 2师1营（400，攻/守…）@F6 对红 8营（400，hold）@G6。
 * 隔离其余单位，保留双方上级与司令官；战斗按单位规范顺序：蓝先出手（rng1），红后出手（rng2）。
 */
function duel(orderText: string | null, opts: { seed?: number } = {}): GameState {
  const seed = opts.seed ?? BASE_SEED;
  const s = fresh(seed);
  isolate(s, ['blue-bn-4', 'red-bn-8', 'blue-reg-4', 'red-reg-8']);
  put(s, 'blue-bn-4', 'F6');
  put(s, 'red-bn-8', 'G6');
  if (orderText !== null) submitOk(s, orderText);
  return s;
}

describe('战斗：基础结算（同时伤害、组织度、战报、统计）', () => {
  it('1v1：按公式同时结算伤害与组织度，lastEffects / stats / 新接触战报正确', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'F6');
    put(s, 'red-bn-8', 'G6');
    submitOk(s, '令2师1营进攻G6区');
    advanceNode(s);

    const [r1, r2] = rngPair();
    // 蓝 2师1营（进攻）→ 红 8营（hold）
    const casRed = expectedCasualties(
      { strength: 400, attackFactor: 1.0, posture: 'attack', org: 100, fatigue: 0, chain: 1.1 },
      { posture: 'hold', fatigue: 0, chainAlive: true, routed: false },
      r1,
    );
    const orgRed = expectedOrgLoss(casRed, 400);
    // 红 8营（hold）→ 蓝 2师1营（进攻姿态受击 0.95）
    const casBlue = expectedCasualties(
      { strength: 400, attackFactor: 1.0, posture: 'hold', org: 100, fatigue: 0, chain: 1.1 },
      { posture: 'attack', fatigue: 0, chainAlive: true, routed: false },
      r2,
    );
    const orgBlue = expectedOrgLoss(casBlue, 400);

    const blue = s.units['blue-bn-4'];
    const red = s.units['red-bn-8'];
    expect(red.strength).toBe(400 - casRed);
    expect(red.org).toBeCloseTo(100 - orgRed, 5);
    expect(blue.strength).toBe(400 - casBlue);
    expect(blue.org).toBeCloseTo(100 - orgBlue, 5);
    expect(blue.state).toBe('normal');
    expect(red.state).toBe('normal');
    // 双方都还在原地（接敌不移动）
    expect(blue.cell).toEqual({ col: 5, row: 5 });
    expect(red.cell).toEqual({ col: 6, row: 5 });

    // lastEffects：按受击格 + 受击方聚合；只有本节点战损
    expect(s.lastEffects.node).toBe(1);
    expect(s.lastEffects.combats).toEqual([
      { cell: 'F6', side: 'blue', casualties: casBlue, targetIds: ['blue-bn-4'] },
      { cell: 'G6', side: 'red', casualties: casRed, targetIds: ['red-bn-8'] },
    ]);

    // stats
    expect(s.stats.blue.lostStrength).toBe(casBlue);
    expect(s.stats.red.lostStrength).toBe(casRed);
    expect(s.stats.blue.remainingStrength).toBe(7500 - casBlue);
    expect(s.stats.red.remainingStrength).toBe(7500 - casRed);
    expect(s.stats.blue.killedStrength).toBe(casRed);
    expect(s.stats.red.killedStrength).toBe(casBlue);
    expect(s.stats.blue.aliveUnits).toBe(31);
    expect(s.stats.red.aliveUnits).toBe(31);
    expect(s.stats.blue.routedUnits).toBe(0);

    // 战报：蓝方新接触红 8营（估计兵力按战后兵力取整）
    const intel = intelAt(s, 1);
    expect(intel).toHaveLength(1);
    expect(intel[0].kind).toBe('intel');
    expect(intel[0].cell).toBe('G6');
    expect(intel[0].text).toBe(
      `G6区发现敌方营部，兵力约 ${estimateStrength(400 - casRed)}。`,
    );
    expect(s.observation.blue.detectedEnemyIds).toEqual(['red-bn-8']);
    expect(s.observation.red.detectedEnemyIds).toEqual(['blue-bn-4']);
  });

  it('姿态系数：进攻/防守/待命/行进/侦察/撤退/突围/收拢 的出手与受击系数', () => {
    interface Case {
      name: string;
      order: string | null;
      posture: Posture;
      /** 战斗结算后单位可能因收拢完成转为 hold */
      postAfter?: Posture;
    }
    const cases: Case[] = [
      { name: '进攻', order: '令2师1营进攻G6区', posture: 'attack' },
      { name: '防守', order: '令2师1营防守', posture: 'defend' },
      { name: '待命', order: null, posture: 'hold' },
      { name: '行进', order: '令2师1营行进至K7区', posture: 'move' },
      { name: '侦察', order: '令2师1营侦察K7区', posture: 'recon' },
      { name: '撤退', order: '令2师1营撤退至G6区', posture: 'retreat' },
      { name: '突围', order: '令2师1营突围至G6区', posture: 'breakout' },
      { name: '收拢', order: '令2师1营收拢', posture: 'rally', postAfter: 'hold' },
    ];
    for (const c of cases) {
      const s = duel(c.order);
      const [r1, r2] = rngPair();
      // 蓝以 c.posture 出手 → 红 8营（hold）
      const casRed = expectedCasualties(
        { strength: 400, attackFactor: 1.0, posture: c.posture, org: 100, fatigue: 0, chain: 1.1 },
        { posture: 'hold', fatigue: 0, chainAlive: true, routed: false },
        r1,
      );
      // 红 8营（hold）→ 蓝以 c.posture 受击
      const casBlue = expectedCasualties(
        { strength: 400, attackFactor: 1.0, posture: 'hold', org: 100, fatigue: 0, chain: 1.1 },
        { posture: c.posture, fatigue: 0, chainAlive: true, routed: false },
        r2,
      );
      advanceNode(s);
      const blue = s.units['blue-bn-4'];
      const red = s.units['red-bn-8'];
      expect(red.strength, `${c.name}: 对红伤害`).toBe(400 - casRed);
      expect(blue.strength, `${c.name}: 蓝受击`).toBe(400 - casBlue);
      expect(blue.cell, `${c.name}: 蓝不移动`).toEqual({ col: 5, row: 5 });
      expect(red.strength, c.name).toBeLessThan(400);
      if (c.postAfter) expect(blue.posture, `${c.name}: 战后姿态`).toBe(c.postAfter);
      else expect(blue.posture, `${c.name}: 姿态`).toBe(c.posture);
    }
  });

  it('疲惫：fatigue > 0 时进攻与受击均 ×0.65', () => {
    // 基准：无疲惫
    const run = (fatigue: number) => {
      const s = duel('令2师1营进攻G6区');
      s.units['blue-bn-4'].fatigue = fatigue;
      advanceNode(s);
      return s;
    };
    const [r1, r2] = rngPair();
    const casRedFresh = expectedCasualties(
      { strength: 400, attackFactor: 1.0, posture: 'attack', org: 100, fatigue: 0, chain: 1.1 },
      { posture: 'hold', fatigue: 0, chainAlive: true, routed: false },
      r1,
    );
    const casBlueFresh = expectedCasualties(
      { strength: 400, attackFactor: 1.0, posture: 'hold', org: 100, fatigue: 0, chain: 1.1 },
      { posture: 'attack', fatigue: 0, chainAlive: true, routed: false },
      r2,
    );
    const casRedTired = expectedCasualties(
      { strength: 400, attackFactor: 1.0, posture: 'attack', org: 100, fatigue: 2, chain: 1.1 },
      { posture: 'hold', fatigue: 0, chainAlive: true, routed: false },
      r1,
    );
    const casBlueTired = expectedCasualties(
      { strength: 400, attackFactor: 1.0, posture: 'hold', org: 100, fatigue: 0, chain: 1.1 },
      { posture: 'attack', fatigue: 2, chainAlive: true, routed: false },
      r2,
    );
    const freshS = run(0);
    const tiredS = run(2);
    expect(tiredS.units['red-bn-8'].strength).toBe(400 - casRedTired);
    expect(tiredS.units['blue-bn-4'].strength).toBe(400 - casBlueTired);
    expect(freshS.units['red-bn-8'].strength).toBe(400 - casRedFresh);
    expect(freshS.units['blue-bn-4'].strength).toBe(400 - casBlueFresh);
    expect(casRedTired).toBeLessThan(casRedFresh);
    expect(casBlueTired).toBeLessThan(casBlueFresh);
  });

  it('不接敌的节点：lastEffects.combats 清空', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'F6');
    put(s, 'red-bn-8', 'G6');
    submitOk(s, '令2师1营进攻G6区');
    advanceNode(s);
    expect(s.lastEffects.combats.length).toBeGreaterThan(0);
    // 撤退脱离：下一节点无战斗
    submitOk(s, '令2师1营撤退');
    advanceNode(s);
    expect(s.lastEffects).toEqual({ node: 2, combats: [] });
    expect(s.units['red-bn-8'].strength).toBeGreaterThan(0);
  });
});

describe('战斗：目标选择（进攻目标格优先 / 威胁最高 / id 字典序）', () => {
  it('进攻订单优先攻击目标格上的相邻敌人', () => {
    const s = fresh();
    isolate(s, ['blue-bn-4', 'red-bn-8', 'red-bn-9', 'blue-reg-4', 'red-reg-8', 'red-reg-9']);
    put(s, 'blue-bn-4', 'F6');
    // 红 8营@F5（id 更小）与红 9营@G6（目标格）
    put(s, 'red-bn-8', 'F5');
    put(s, 'red-bn-9', 'G6');
    submitOk(s, '令2师1营进攻G6区');
    advanceNode(s);
    expect(s.units['red-bn-9'].strength).toBeLessThan(400); // 优先打目标格上的 9营
    // 红 8营未受蓝 2师1营攻击（它仍是 400），但它与蓝 2师1营相邻…
    // 蓝 2师1营是唯一蓝方作战单位，不会攻击 F5 的 8营
    expect(s.units['red-bn-8'].strength).toBe(400);
  });

  it('无目标格优先时：选择威胁最高的相邻敌人；平局取 id 字典序小者', () => {
    // 威胁 = strength * attackFactor * postureOut；同姿态 hold 下 400 > 200 → 打 9营
    const s = fresh();
    isolate(s, ['blue-bn-4', 'red-bn-8', 'red-bn-9', 'blue-reg-4', 'red-reg-8', 'red-reg-9']);
    put(s, 'blue-bn-4', 'F6'); // hold（无订单）
    put(s, 'red-bn-8', 'F5', { strength: 200 });
    put(s, 'red-bn-9', 'G6', { strength: 400 });
    advanceNode(s);
    expect(s.units['red-bn-9'].strength).toBeLessThan(400); // 高威胁者被攻击
    expect(s.units['red-bn-8'].strength).toBe(200); // 低威胁者未受蓝方攻击

    // 平局：两名相邻敌人同为 400、hold → id 字典序小者 red-bn-8 被攻击
    const s2 = fresh();
    isolate(s2, ['blue-bn-4', 'red-bn-8', 'red-bn-9', 'blue-reg-4', 'red-reg-8', 'red-reg-9']);
    put(s2, 'blue-bn-4', 'F6');
    put(s2, 'red-bn-8', 'F5');
    put(s2, 'red-bn-9', 'G6');
    advanceNode(s2);
    // 只有相邻的敌人会被考虑；F5 与 G6 都与 F6 相邻
    expect(s2.units['red-bn-8'].strength).toBeLessThan(400);
    expect(s2.units['red-bn-9'].strength).toBe(400);
  });
});

describe('战斗：指挥链减益', () => {
  it('上级健在：己方出手 ×1.10；上级阵亡：×0.85', () => {
    const run = (keepParent: boolean) => {
      const s = fresh();
      const keep = ['blue-bn-4', 'red-bn-8', 'red-reg-8'];
      if (keepParent) keep.push('blue-reg-4');
      isolate(s, keep);
      put(s, 'blue-bn-4', 'F6');
      put(s, 'red-bn-8', 'G6');
      submitOk(s, '令2师1营进攻G6区');
      advanceNode(s);
      return s.units['red-bn-8'].strength;
    };
    const r1 = rngOne();
    const withParent = expectedCasualties(
      { strength: 400, attackFactor: 1.0, posture: 'attack', org: 100, fatigue: 0, chain: 1.1 },
      { posture: 'hold', fatigue: 0, chainAlive: true, routed: false },
      r1,
    );
    const noParent = expectedCasualties(
      { strength: 400, attackFactor: 1.0, posture: 'attack', org: 100, fatigue: 0, chain: 0.85 },
      { posture: 'hold', fatigue: 0, chainAlive: true, routed: false },
      r1,
    );
    expect(noParent).toBeLessThan(withParent);
    expect(run(true)).toBe(400 - withParent);
    expect(run(false)).toBe(400 - noParent);
  });

  it('目标上级阵亡：受击易伤 ×1.15', () => {
    const run = (keepTargetParent: boolean) => {
      const s = fresh();
      const keep = ['blue-bn-4', 'red-bn-8', 'blue-reg-4'];
      if (keepTargetParent) keep.push('red-reg-8');
      isolate(s, keep);
      put(s, 'blue-bn-4', 'F6');
      put(s, 'red-bn-8', 'G6');
      submitOk(s, '令2师1营进攻G6区');
      advanceNode(s);
      return s.units['red-bn-8'].strength;
    };
    const r1 = rngOne();
    const chainIntact = expectedCasualties(
      { strength: 400, attackFactor: 1.0, posture: 'attack', org: 100, fatigue: 0, chain: 1.1 },
      { posture: 'hold', fatigue: 0, chainAlive: true, routed: false },
      r1,
    );
    const chainBroken = expectedCasualties(
      { strength: 400, attackFactor: 1.0, posture: 'attack', org: 100, fatigue: 0, chain: 1.1 },
      { posture: 'hold', fatigue: 0, chainAlive: false, routed: false },
      r1,
    );
    expect(chainBroken).toBeGreaterThan(chainIntact);
    expect(run(true)).toBe(400 - chainIntact);
    expect(run(false)).toBe(400 - chainBroken);
  });

  it('打散单位更易受击（×1.15）：同为收拢姿态，打散者承受 1.10×1.15', () => {
    const run = (routed: boolean) => {
      const s = fresh();
      isolate(s, ['blue-bn-4', 'red-bn-8', 'blue-reg-4', 'red-reg-8']);
      put(s, 'blue-bn-4', 'F6');
      put(s, 'red-bn-8', 'G6');
      if (routed) forceRally(s, 'red-bn-8'); // 打散 + 收拢：原地不动、姿态 rally
      else s.units['red-bn-8'].posture = 'rally';
      submitOk(s, '令2师1营进攻G6区');
      advanceNode(s);
      return s.units['red-bn-8'].strength;
    };
    const r1 = rngOne();
    const attacker = { strength: 400, attackFactor: 1.0, posture: 'attack' as const, org: 100, fatigue: 0, chain: 1.1 };
    const base = expectedCasualties(
      attacker,
      { posture: 'rally', fatigue: 0, chainAlive: true, routed: false },
      r1,
    );
    const routedCas = expectedCasualties(
      attacker,
      { posture: 'rally', fatigue: 0, chainAlive: true, routed: true },
      r1,
    );
    expect(routedCas).toBeGreaterThan(base);
    expect(run(false)).toBe(400 - base);
    expect(run(true)).toBe(400 - routedCas);
  });
});

describe('战斗：打散、歼灭与战报', () => {
  it('组织度归零 → 打散：姿态 retreat、取消订单、仅首次记录；战报与接触文本正确', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'F6');
    put(s, 'red-bn-8', 'G6', { org: 4 });
    submitOk(s, '令2师1营进攻G6区');
    advanceNode(s);
    const red = s.units['red-bn-8'];
    expect(red.strength).toBeGreaterThan(80); // 不是兵力触发
    expect(red.org).toBe(0);
    expect(red.state).toBe('routed');
    expect(red.posture).toBe('retreat');
    expect(red.order).toBeNull();
    expect(red.strength).toBeLessThan(400);
    expect(s.stats.red.routedUnits).toBe(1);
    expect(s.stats.red.routedByType.battalion).toBe(1);
    expect(s.stats.red.aliveUnits).toBe(31);
    // 战报：接触（打散营部）+ 战果（敌方被打散）
    const intel = intelAt(s, 1);
    const contact = intel.find((e) => e.kind === 'intel');
    const combat = intel.find((e) => e.kind === 'combat');
    expect(contact?.text).toBe(
      `G6区发现敌方打散营部，残部约 ${estimateStrength(red.strength)}。`,
    );
    expect(contact?.text).not.toContain('6营'); // 不泄露番号
    expect(combat?.text).toBe('敌方营部被打散，残部后撤。');
    expect(combat?.cell).toBe('G6');
    // 仍处于目视接触（存活且相邻）
    expect(s.observation.blue.detectedEnemyIds).toContain('red-bn-8');
    // 打散单位下一节点自动后撤（rally 之外不再接敌移动）
    advanceNode(s);
    expect(red.cell).not.toEqual({ col: 6, row: 5 });
  });

  it('兵力 ≤ 20% → 打散（即使组织度仍高）', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'F6');
    put(s, 'red-bn-8', 'G6', { strength: 100 });
    submitOk(s, '令2师1营进攻G6区');
    advanceNode(s);
    const red = s.units['red-bn-8'];
    expect(red.state).toBe('routed');
    expect(red.strength).toBeLessThanOrEqual(80);
    expect(red.strength).toBeGreaterThan(0);
    expect(red.org).toBeGreaterThan(0);
    expect(red.posture).toBe('retreat');
  });

  it('已打散单位再次受击不会重复记录“被打散”', () => {
    const s = fresh();
    isolate(s, ['blue-bn-4', 'red-bn-8', 'blue-reg-4', 'red-reg-8']);
    put(s, 'blue-bn-4', 'F6');
    put(s, 'red-bn-8', 'G6', { strength: 300, org: 0 });
    forceRally(s, 'red-bn-8'); // 打散 + 收拢（原地），避免自动后撤
    submitOk(s, '令2师1营进攻G6区');
    advanceNode(s);
    const red = s.units['red-bn-8'];
    expect(red.state).toBe('routed');
    expect(red.strength).toBeLessThan(300);
    expect(red.strength).toBeGreaterThan(80);
    const intel = intelAt(s, 1);
    expect(intel.some((e) => e.kind === 'combat' && e.text.includes('被打散'))).toBe(false);
    // 新接触仍按打散状态播报
    expect(intel.some((e) => e.kind === 'intel' && e.text.includes('发现敌方打散营部'))).toBe(true);
  });

  it('歼灭：兵力归零、移除目视、清 ghost、记录战报与统计；不泄露番号', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'F6');
    put(s, 'red-bn-8', 'G6', { strength: 30 });
    // 预置一条 ghost（模拟此前脱离接触），歼灭时应清除
    s.observation.blue.ghosts = [
      {
        unitId: 'red-bn-8',
        cell: { col: 6, row: 5 },
        type: 'battalion',
        estimatedStrength: 400,
        routed: false,
        lastSeenNode: 0,
        expiresNode: 9,
      },
    ];
    submitOk(s, '令2师1营进攻G6区');
    advanceNode(s);
    const red = s.units['red-bn-8'];
    expect(red.strength).toBe(0);
    // 单位保留在 units 中（供损失统计），但不存活
    expect(s.units['red-bn-8']).toBeTruthy();
    expect(s.observation.blue.detectedEnemyIds).not.toContain('red-bn-8');
    expect(s.observation.blue.ghosts).toEqual([]);
    const intel = intelAt(s, 1);
    expect(intel.map((e) => e.text)).toEqual(['确认歼灭敌方营部（约 400）。']);
    expect(intel[0].kind).toBe('combat');
    expect(intel[0].cell).toBe('G6');
    expect(intel[0].text).not.toContain('6营');
    // 蓝 2师1营也会被垂死反击
    expect(s.units['blue-bn-4'].strength).toBeLessThan(400);
    expect(s.stats.red.aliveUnits).toBe(30);
    expect(s.stats.red.lostByType.battalion).toBe(1);
    expect(s.stats.red.lostStrength).toBe(400); // 30 兵 + 400 上限？见下
    expect(s.stats.blue.killedStrength).toBe(s.stats.red.lostStrength);
  });

  it('己方单位被歼灭：enemy 战报 + 统计', () => {
    const s = fresh();
    isolate(s, ['blue-bn-4', 'red-bn-8', 'blue-reg-4', 'red-reg-8']);
    put(s, 'blue-bn-4', 'F6', { strength: 30 });
    put(s, 'red-bn-8', 'G6');
    advanceNode(s);
    const blue = s.units['blue-bn-4'];
    expect(blue.strength).toBe(0);
    const intel = intelAt(s, 1);
    expect(intel.some((e) => e.kind === 'enemy' && e.text === '我方2师1营被歼灭。')).toBe(true);
    // 隔离后蓝方仅剩司令官（120）与 2师1团部（200）
    expect(s.stats.blue.aliveUnits).toBe(2);
    expect(s.stats.blue.remainingStrength).toBe(320);
    expect(s.stats.blue.lostByType.battalion).toBe(9);
    // 红 8营被垂死一击打掉少量兵力
    expect(s.units['red-bn-8'].strength).toBeLessThan(400);
    // 蓝方已无单位能目视 G6（2师1营阵亡；其余单位在隔离中）→ 红 8营不再出现在蓝方观察中
    expect(s.observation.blue.detectedEnemyIds).toEqual([]);
    expect(intelAt(s, 1).some((e) => e.kind === 'intel')).toBe(false);
    // 红方仍能看到……蓝方已无存活作战单位在附近 → 红方也无目视接触
    expect(s.observation.red.detectedEnemyIds).toEqual([]);
  });

  it('己方单位被打散：warning 战报，下一节点自动后撤', () => {
    const s = fresh();
    isolate(s, ['blue-bn-4', 'red-bn-8', 'blue-reg-4', 'red-reg-8']);
    put(s, 'blue-bn-4', 'F6', { org: 3 });
    put(s, 'red-bn-8', 'G6');
    // 待命：不恢复组织度，受击后 org 归零 → 打散
    submitOk(s, '令2师1营待命');
    advanceNode(s);
    const blue = s.units['blue-bn-4'];
    expect(blue.state).toBe('routed');
    expect(blue.posture).toBe('retreat');
    expect(blue.order?.status).not.toBe('active');
    const intel = intelAt(s, 1);
    const warn = intel.find((e) => e.kind === 'warning');
    expect(warn?.text).toBe('我方2师1营被打散，正在后撤！');
    expect(warn?.cell).toBe('F6');
    expect(s.stats.blue.routedUnits).toBe(1);
    expect(s.stats.blue.routedByType.battalion).toBe(1);
    // 下一节点：自动向基地方向后撤（脱离接触）
    const before = { col: blue.cell.col, row: blue.cell.row };
    advanceNode(s);
    expect(blue.cell.col !== before.col || blue.cell.row !== before.row).toBe(true);
  });

  it('多目标歼灭/己方损失聚合成一条战果战报；同时阵亡也能聚合', () => {
    // 两个红营同时被歼灭 → 一条聚合战报
    const s = fresh();
    isolate(s, ['blue-bn-4', 'blue-bn-9', 'red-bn-8', 'red-bn-9', 'blue-reg-4', 'blue-reg-9', 'red-reg-8', 'red-reg-9']);
    put(s, 'blue-bn-4', 'F6', { strength: 400 });
    put(s, 'red-bn-8', 'G6', { strength: 30 });
    put(s, 'blue-bn-9', 'F3', { strength: 400 });
    put(s, 'red-bn-9', 'G3', { strength: 30 });
    submitOk(s, '令2师1营进攻G6区；令3师3营进攻G3区');
    advanceNode(s);
    expect(s.units['red-bn-8'].strength).toBe(0);
    expect(s.units['red-bn-9'].strength).toBe(0);
    const combat = intelAt(s, 1).filter((e) => e.kind === 'combat');
    expect(combat).toHaveLength(1);
    expect(combat[0].text).toBe('确认歼灭敌方营部×2（约 800）。');

    // 同归于尽：双方 1 兵互殴 → 同时阵亡，聚合成一条（含敌方与我方）
    const t = fresh();
    isolate(t, ['blue-bn-4', 'red-bn-8', 'blue-reg-4', 'red-reg-8']);
    put(t, 'blue-bn-4', 'F6', { strength: 1 });
    put(t, 'red-bn-8', 'G6', { strength: 1 });
    submitOk(t, '令2师1营进攻G6区');
    advanceNode(t);
    expect(t.units['blue-bn-4'].strength).toBe(0);
    expect(t.units['red-bn-8'].strength).toBe(0);
    const combat2 = intelAt(t, 1).filter((e) => e.kind === 'enemy' || e.kind === 'combat');
    expect(combat2).toHaveLength(1);
    expect(combat2[0].text).toBe('确认歼灭敌方营部×1（约 400）；我方2师1营被歼灭。');
    expect(combat2[0].kind).toBe('enemy');
    // 双方都没有单位被目视 → 不产生接触战报
    expect(intelAt(t, 1).some((e) => e.kind === 'intel')).toBe(false);
  });

  it('敌方被歼后不再出现在 observation；己方被歼不影响敌方观察自身存活单位', () => {
    const s = fresh();
    put(s, 'blue-bn-4', 'F6');
    put(s, 'red-bn-8', 'G6', { strength: 20 });
    submitOk(s, '令2师1营进攻G6区');
    advanceNode(s);
    expect(s.units['red-bn-8'].strength).toBe(0);
    expect(s.observation.blue.detectedEnemyIds).toEqual([]);
    expect(s.observation.red.detectedEnemyIds).toEqual(['blue-bn-4']);
  });
});

describe('战斗：工程师/上级单位与攻防细节', () => {
  it('进攻方攻击系数与兵种：营（1.00）远强于排（0.35）', () => {
    // 同为 400 兵、进攻姿态，目标同为红 8营：营 vs 团部（200*0.55）
    const run = (attackerId: string, attackerCell: string, order: string) => {
      const s = fresh();
      isolate(s, [attackerId, 'red-bn-8', `red-reg-8`, 'blue-reg-4', 'blue-cmd']);
      put(s, attackerId, attackerCell);
      put(s, 'red-bn-8', 'G6');
      submitOk(s, order);
      advanceNode(s);
      return 400 - s.units['red-bn-8'].strength;
    };
    const bn = run('blue-bn-4', 'F6', '令2师1营进攻G6区');
    const reg = run('blue-reg-4', 'F6', '令2师1团部进攻G6区');
    const r1 = rngOne();
    const expectBn = expectedCasualties(
      { strength: 400, attackFactor: 1.0, posture: 'attack', org: 100, fatigue: 0, chain: 1.1 },
      { posture: 'hold', fatigue: 0, chainAlive: true, routed: false },
      r1,
    );
    // 团部：200*0.55，上级（师部）被隔离阵亡 → chain 0.85；师部 parentId null，这里按 0.85 计算
    const expectReg = expectedCasualties(
      { strength: 200, attackFactor: 0.55, posture: 'attack', org: 100, fatigue: 0, chain: 0.85 },
      { posture: 'hold', fatigue: 0, chainAlive: true, routed: false },
      r1,
    );
    expect(bn).toBe(expectBn);
    expect(reg).toBe(expectReg);
    expect(bn).toBeGreaterThan(reg);
  });

  it('司令官/师部无上级：指挥链系数恒 1.0', () => {
    // 蓝司令官（120*0.5，无上级）在 F6 攻击红 8营；无上级 → chain 1.0
    const s = fresh();
    isolate(s, ['blue-cmd', 'red-bn-8', 'red-reg-8']);
    put(s, 'blue-cmd', 'F6');
    put(s, 'red-bn-8', 'G6');
    submitOk(s, '令司令官进攻G6区');
    advanceNode(s);
    const r1 = rngOne();
    const cas = expectedCasualties(
      { strength: 120, attackFactor: 0.5, posture: 'attack', org: 100, fatigue: 0, chain: 1.0 },
      { posture: 'hold', fatigue: 0, chainAlive: true, routed: false },
      r1,
    );
    expect(400 - s.units['red-bn-8'].strength).toBe(cas);
  });
});
