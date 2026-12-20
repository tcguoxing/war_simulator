import { describe, expect, it } from 'vitest';
import { createGame, previewCommand, type GameState } from '../../src/game';
import {
  applySuggestion,
  buildCommandSuggestions,
  getSuggestionContext,
} from '../../src/lib/suggestions';

function fresh(): GameState {
  return createGame({ durationSec: 600, backyard: true, difficulty: 'veteran', seed: 11, timing: 'turn', turnLimitMs: 0 });
}

const labels = (s: GameState, input: string): string[] => buildCommandSuggestions(s, input).map((item) => item.label);

describe('阵地与集团：A–D 阵地 + C集团 → B阵地', () => {
  it('初始站位：A阵地(E2)=8营、C阵地(E5)=9营；B/D 为空', () => {
    const s = fresh();
    expect(s.units['blue-bn-8'].cell).toEqual({ col: 4, row: 1 });
    expect(s.units['blue-bn-9'].cell).toEqual({ col: 4, row: 4 });
    const a = previewCommand(s, 'A集团防守');
    expect(a.ok).toBe(true);
    expect(a.items[0].unitIds).toEqual(['blue-bn-8']);
    const c = previewCommand(s, 'C集团防守');
    expect(c.ok).toBe(true);
    expect(c.items[0].unitIds).toEqual(['blue-bn-9']);
  });

  it('C集团全部转移到B阵地：选中的是 C阵地上的全部单位，目标是 B阵地 (F2)', () => {
    const s = fresh();
    const p = previewCommand(s, 'C集团全部转移到B阵地');
    expect(p.ok, p.errors.map((e) => e.message).join(' | ')).toBe(true);
    expect(p.items).toHaveLength(1);
    const item = p.items[0];
    expect(item.kind).toBe('move');
    expect(item.unitIds).toEqual(['blue-bn-9']);
    expect(item.target).toEqual({ col: 5, row: 1 });
    expect(item.targetKey).toBe('F2');
    expect(item.summary).toContain('C集团全部');
    expect(item.summary).toContain('B阵地');
    expect(item.summary).toContain('F2区');
  });

  it('A阵地全部转移到B阵地：A阵地后接“全部”仍按集团选择器解析，而不是目标', () => {
    const s = fresh();
    const p = previewCommand(s, 'A阵地全部转移到B阵地');
    expect(p.ok, p.errors.map((e) => e.message).join(' | ')).toBe(true);
    expect(p.items[0].unitIds).toEqual(['blue-bn-8']);
    expect(p.items[0].targetKey).toBe('F2');
  });

  it('直接命令单位去阵地：前往 / 去 / 转移；A5区坐标仍然有效', () => {
    const s = fresh();
    const go1 = previewCommand(s, '3师2营前往D阵地');
    expect(go1.ok, go1.errors.map((e) => e.message).join(' | ')).toBe(true);
    expect(go1.items[0].unitIds).toEqual(['blue-bn-8']);
    expect(go1.items[0].kind).toBe('move');
    expect(go1.items[0].targetKey).toBe('F5');

    const go2 = previewCommand(s, '1师1营去B阵地');
    expect(go2.ok).toBe(true);
    expect(go2.items[0].unitIds).toEqual(['blue-bn-1']);
    expect(go2.items[0].targetKey).toBe('F2');
    expect(go2.items[0].kind).toBe('move');

    const coord = previewCommand(s, '3师2营前往A5区');
    expect(coord.ok).toBe(true);
    expect(coord.items[0].targetKey).toBe('A5');
  });

  it('空阵地集团给出可操作错误；未知阵地给出提示', () => {
    const s = fresh();
    const empty = previewCommand(s, 'B集团防守');
    expect(empty.ok).toBe(false);
    expect(empty.errors[0].message).toContain('B阵地当前没有我方单位');
    const unknown = previewCommand(s, '3师2营前往E阵地');
    expect(unknown.ok).toBe(false);
    expect(unknown.errors.map((e) => e.message).join(' ')).toContain('阵地');
  });

  it('不再需要“令”字：直接写番号 + 行动即可；旧写法“令…”仍兼容', () => {
    const s = fresh();
    const plain = previewCommand(s, '3师2营进攻F4区');
    expect(plain.ok).toBe(true);
    expect(plain.items[0].kind).toBe('attack');
    expect(plain.items[0].targetKey).toBe('F4');
    const legacy = previewCommand(s, '令3师2营进攻F4区');
    expect(legacy.ok).toBe(true);
    expect(legacy.items[0].unitIds).toEqual(plain.items[0].unitIds);
  });
});

describe('模糊过滤搜索：输入番号/集团给下拉建议', () => {
  it('输入 3：给出与 3 相关的单位与集团（全局 3师/3团/3营/3排 与 3师各部；徽标显示短番号）', () => {
    const s = fresh();
    const suggestions = buildCommandSuggestions(s, '3');
    const out = suggestions.map((item) => item.label);
    expect(out).toContain('3师部');
    expect(out).toContain('1师3团部');
    expect(out).toContain('1师3营');
    expect(out).toContain('1师3营1排');
    expect(out).toContain('3师各部');
    expect(out).toContain('3师2营');
    expect(out.length).toBeGreaterThan(8);
    const badges = suggestions.map((item) => item.badge);
    expect(badges).toContain('3师');
    expect(badges).toContain('3团');
    expect(badges).toContain('3营');
    expect(badges).toContain('3排');
  });

  it('输入 3师2营：精确单位排第一，并给出其排与整营', () => {
    const s = fresh();
    const out = labels(s, '3师2营');
    expect(out[0]).toBe('3师2营');
    expect(out).toContain('3师2营各部');
    expect(out).toContain('3师2营1排');
  });

  it('输入 2营：三个师的 2营都出现（1师2营 / 2师2营 / 3师2营）', () => {
    const s = fresh();
    const out = labels(s, '2营');
    expect(out).toContain('1师2营');
    expect(out).toContain('2师2营');
    expect(out).toContain('3师2营');
  });

  it('数字串与中文数字：32 / 三师二营 都能搜到 3师2营（32 同时匹配 3师2团部）', () => {
    const s = fresh();
    expect(labels(s, '32')).toContain('3师2营');
    expect(labels(s, '32')).toContain('3师2团部');
    expect(labels(s, '三师二营')[0]).toBe('3师2营');
  });

  it('集团与阵地：C集团/A集团 可搜到；已写行动词后不再弹建议', () => {
    const s = fresh();
    expect(labels(s, 'C集团')).toContain('C集团');
    const a = buildCommandSuggestions(s, 'A');
    expect(a.map((x) => x.label)).toContain('A集团');
    expect(labels(s, '3师2营进攻')).toEqual([]);
    expect(labels(s, '')).toEqual([]);
  });

  it('应用建议：替换当前子句的番号片段，保留前面的命令与末尾空格', () => {
    const s = fresh();
    const pick = buildCommandSuggestions(s, '3师2营').find((x) => x.label === '3师2营');
    expect(pick).toBeDefined();
    expect(applySuggestion('2师3营进攻F4区；3师2营', pick!)).toBe('2师3营进攻F4区；3师2营 ');
    const ctx = getSuggestionContext('2师3营进攻F4区；3师2营');
    expect(ctx?.query).toBe('3师2营');
    expect(ctx?.start).toBe('2师3营进攻F4区；'.length);
    // 旧写法“令”也会被替换掉
    expect(applySuggestion('令3师2', pick!)).toBe('3师2营 ');
    expect(getSuggestionContext('令3师2')?.query).toBe('3师2');
    // 已有行动词则不再有建议上下文
    expect(getSuggestionContext('3师2营进攻F4区')).toBeNull();
  });
});
