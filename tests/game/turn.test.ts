import { describe, expect, it } from 'vitest';
import {
  advanceNode,
  clockAtElapsed,
  createGame,
  endByTime,
  getClock,
  submitCommand,
} from '../../src/game';

describe('turn 模式：玩家回合与真实倒计时', () => {
  it('创建：totalNodes=0、时长由 remainingMs 控制、2 分钟部署窗口、时钟按真实时间', () => {
    const s = createGame({
      durationSec: 600,
      backyard: true,
      difficulty: 'veteran',
      seed: 7,
      timing: 'turn',
      turnLimitMs: 120000,
    });
    expect(s.config.timing).toBe('turn');
    expect(s.config.turnLimitMs).toBe(120000);
    expect(s.totalNodes).toBe(0);
    expect(s.remainingMs).toBe(600000);
    expect(getClock(s)).toEqual({ clock: '05:00', phase: '拂晓' });
    // 默认（不传 turnLimitMs）即为 2 分钟；超过上限被夹到 2 分钟；非法值回退 2 分钟
    const defaults = createGame({ durationSec: 600, backyard: true, difficulty: 'veteran', seed: 7, timing: 'turn' });
    expect(defaults.config.turnLimitMs).toBe(120000);
    const tooBig = createGame({ durationSec: 600, backyard: true, difficulty: 'veteran', seed: 7, timing: 'turn', turnLimitMs: 999_999 });
    expect(tooBig.config.turnLimitMs).toBe(120000);
    const shorter = createGame({ durationSec: 600, backyard: true, difficulty: 'veteran', seed: 7, timing: 'turn', turnLimitMs: 45_000 });
    expect(shorter.config.turnLimitMs).toBe(45_000);
    const bad = createGame({ durationSec: 600, backyard: true, difficulty: 'veteran', seed: 7, timing: 'turn', turnLimitMs: Number.NaN });
    expect(bad.config.turnLimitMs).toBe(120000);
    // auto 模式不受影响
    const auto = createGame({ durationSec: 600, backyard: true, difficulty: 'veteran', seed: 7 });
    expect(auto.config.timing).toBe('auto');
    expect(auto.totalNodes).toBe(150);
  });

  it('推进：elapsedMs 从 remainingMs 扣除，时钟随真实进度变化；不按 4 秒节点计', () => {
    const s = createGame({
      durationSec: 600,
      backyard: true,
      difficulty: 'veteran',
      seed: 7,
      timing: 'turn',
      turnLimitMs: 120000,
    });
    advanceNode(s, 45000);
    expect(s.node).toBe(1);
    expect(s.remainingMs).toBe(555000);
    expect(getClock(s)).toEqual(clockAtElapsed(45000, 600000));
    advanceNode(s, 15000);
    expect(s.node).toBe(2);
    expect(s.remainingMs).toBe(540000);
    expect(getClock(s).clock).toBe('06:12');
    // 超过剩余时间会被夹到 0
    advanceNode(s, 999999);
    expect(s.remainingMs).toBe(0);
    expect(s.ended).toBe(true);
    expect(s.outcome?.reason).toBe('time');
  });

  it('命令在本次按 Enter 推进的回合内生效', () => {
    const s = createGame({
      durationSec: 300,
      backyard: true,
      difficulty: 'veteran',
      seed: 11,
      timing: 'turn',
    });
    const result = submitCommand(s, '令2师3营进攻F4区');
    expect(result.ok).toBe(true);
    const before = s.units['blue-bn-6'].cell;
    advanceNode(s, 12000);
    const after = s.units['blue-bn-6'].cell;
    expect(after).not.toEqual(before);
    expect(s.units['blue-bn-6'].order?.kind).toBe('attack');
    expect(s.node).toBe(1);
    expect(s.remainingMs).toBe(288000);
  });

  it('endByTime：整体倒计时归零立即按剩余兵力判定，不推进回合；重复调用无效', () => {
    const s = createGame({
      durationSec: 300,
      backyard: true,
      difficulty: 'veteran',
      seed: 3,
      timing: 'turn',
    });
    const nodeBefore = s.node;
    expect(endByTime(s)).toBe(true);
    expect(s.ended).toBe(true);
    expect(s.node).toBe(nodeBefore);
    expect(s.remainingMs).toBe(0);
    expect(s.outcome?.reason).toBe('time');
    expect(s.intel.some((entry) => entry.kind === 'success' || entry.kind === 'enemy' || entry.kind === 'warning')).toBe(true);
    expect(endByTime(s)).toBe(false);
    const cmd = submitCommand(s, '令1师各部防守');
    expect(cmd.ok).toBe(false);
    // 已结束后推进不生效
    advanceNode(s, 1000);
    expect(s.node).toBe(nodeBefore);
  });

  it('endByTime 与剩余兵力/存活单位数判定一致（平局分支）', () => {
    const s = createGame({
      durationSec: 300,
      backyard: true,
      difficulty: 'veteran',
      seed: 3,
      timing: 'turn',
    });
    // 清空所有单位：双方总兵力 0；但司令官阵亡优先，应判定为平局（commander）
    for (const id of s.unitIds) s.units[id].strength = 0;
    endByTime(s);
    expect(s.ended).toBe(true);
    // 时限判定只看胜负；双方司令官都阵亡时 checkVictory 未运行，endByTime 以 time 结算为平局
    expect(s.outcome?.winner).toBe('draw');
    expect(s.outcome?.reason).toBe('time');
  });

  it('turnLimitMs=0：手动结束回合（没有部署倒计时）；整体倒计时仍按实际耗时扣减', () => {
    const s = createGame({
      durationSec: 300,
      backyard: true,
      difficulty: 'veteran',
      seed: 7,
      timing: 'turn',
      turnLimitMs: 0,
    });
    expect(s.config.turnLimitMs).toBe(0);
    expect(s.remainingMs).toBe(300000);
    // 即使过很久，引擎也不会自己结束回合；只有 UI 调用 endByTime 才会按整体倒计时结算。
    advanceNode(s, 150000);
    expect(s.node).toBe(1);
    expect(s.remainingMs).toBe(150000);
    expect(s.ended).toBe(false);
    expect(endByTime(s)).toBe(true);
    expect(s.remainingMs).toBe(0);
    expect(s.outcome?.reason).toBe('time');
  });

  it('roundLimit=8：前 7 回合不结束；第 8 次按 Enter 后按剩余兵力结算，reason=rounds', () => {
    const s = createGame({
      durationSec: 600,
      backyard: true,
      difficulty: 'veteran',
      seed: 11,
      timing: 'turn',
      turnLimitMs: 0,
      roundLimit: 8,
    });
    expect(s.config.roundLimit).toBe(8);
    expect(s.totalNodes).toBe(0);
    expect(getClock(s)).toEqual({ clock: '05:00', phase: '拂晓' });
    for (let i = 0; i < 7; i += 1) {
      advanceNode(s, 1000);
      expect(s.node).toBe(i + 1);
      expect(s.ended, `第 ${i + 1} 回合后不应结束`).toBe(false);
    }
    expect(s.outcome).toBeNull();
    advanceNode(s, 1000);
    expect(s.node).toBe(8);
    expect(s.ended).toBe(true);
    expect(s.outcome?.reason).toBe('rounds');
    expect(s.outcome?.detail).toContain('双方各 8 招');
    expect(s.elapsedMs).toBe(8000);
    expect(getClock(s)).toEqual({ clock: '17:00', phase: '夜晚' });
    const blue = s.stats.blue.remainingStrength;
    const red = s.stats.red.remainingStrength;
    if (blue !== red) expect(s.outcome?.winner).toBe(blue > red ? 'blue' : 'red');
  });

  it('roundLimit 优先于整局时限：即使 elapsed 超过 duration，也只在回合数到后结束', () => {
    const s = createGame({
      durationSec: 5,
      backyard: true,
      difficulty: 'veteran',
      seed: 11,
      timing: 'turn',
      turnLimitMs: 0,
      roundLimit: 2,
    });
    advanceNode(s, 10000);
    expect(s.node).toBe(1);
    expect(s.remainingMs).toBe(0);
    expect(s.ended).toBe(false);
    advanceNode(s, 10000);
    expect(s.node).toBe(2);
    expect(s.ended).toBe(true);
    expect(s.outcome?.reason).toBe('rounds');
    expect(s.outcome?.detail).toContain('双方各 2 招');
    expect(s.elapsedMs).toBe(20000);
    expect(s.remainingMs).toBe(0);
  });

  it('roundLimit 平局分支：双方仅剩司令官且兵力相等 → 平局（rounds）；不按时间判定', () => {
    const s = createGame({
      durationSec: 300,
      backyard: true,
      difficulty: 'recruit',
      seed: 11,
      timing: 'turn',
      turnLimitMs: 0,
      roundLimit: 1,
    });
    for (const id of s.unitIds) {
      if (id !== 'blue-cmd' && id !== 'red-cmd') s.units[id].strength = 0;
    }
    advanceNode(s, 1000);
    expect(s.ended).toBe(true);
    expect(s.outcome?.reason).toBe('rounds');
    expect(s.outcome?.winner).toBe('draw');
    expect(s.outcome?.detail).toContain('判定平局');
  });

  it('roundLimit 参数解析：默认 0（按整局时长）；正数夹取到 99；非法值回退 0', () => {
    const base = { durationSec: 600, backyard: true, difficulty: 'veteran' as const, seed: 7, timing: 'turn' as const, turnLimitMs: 0 };
    expect(createGame(base).config.roundLimit).toBe(0);
    expect(createGame({ ...base, roundLimit: 8 }).config.roundLimit).toBe(8);
    expect(createGame({ ...base, roundLimit: 200 }).config.roundLimit).toBe(99);
    expect(createGame({ ...base, roundLimit: Number.NaN }).config.roundLimit).toBe(0);
    expect(createGame({ ...base, roundLimit: -3 }).config.roundLimit).toBe(0);
  });

  it('turn 慢节奏兜底：5 分钟局第 1 回合用满 2 分钟时，王牌 AI 按整局进度转入进攻；auto 模式节奏不变', () => {
    const hasRedAttack = (s: ReturnType<typeof createGame>): boolean =>
      Object.values(s.units).some((u) => u.side === 'red' && u.strength > 0 && u.order?.kind === 'attack' && u.order?.status === 'active');
    const turn = createGame({
      durationSec: 300,
      backyard: true,
      difficulty: 'ace',
      seed: 11,
      timing: 'turn',
      turnLimitMs: 120000,
    });
    expect(hasRedAttack(turn)).toBe(false);
    advanceNode(turn, 120000); // 进度 40% ≥ ace 的 20% 兜底；ace 每回合规划
    expect(turn.node).toBe(1);
    expect(hasRedAttack(turn)).toBe(true);

    // 同样的 5 分钟/王牌在 auto 模式第 1 回合（4 秒）不会提前进攻（engageNode=3）
    const auto = createGame({ durationSec: 300, backyard: true, difficulty: 'ace', seed: 11 });
    advanceNode(auto);
    expect(auto.node).toBe(1);
    expect(hasRedAttack(auto)).toBe(false);
  });
});
