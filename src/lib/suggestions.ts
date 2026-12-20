/**
 * 命令终端的模糊过滤搜索（自动补全）。
 *
 * 输入命令开头的部队/集团片段（如 `3`、`3师2营`、`C集团`）时，给出可操作的下拉建议：
 *   - 我方存活单位（完整番号 + 全军短番号 + 当前位置/状态）
 *   - 可整体指挥的建制（`3师各部`、`3师2营各部`、`3师各排`、`所有排`、`全军`…）
 *   - 已有部队驻守的阵地集团（`A集团`、`C集团`…）
 *
 * 匹配：子串匹配 + 去分隔后的数字串匹配（`32` 也能匹配 `3师2营`）+ 中文数字归一化。
 * 只读取蓝方存活单位，敌方与未探明单位不会出现在建议里。
 */
import {
  POSTS,
  coordToKey,
  type GameState,
  type PostPoint,
  type Unit,
  type UnitType,
} from '../game';
import { ACTION_WORDS, resolveSelector } from '../game/parser';
import {
  TYPE_CHAR,
  TYPE_FULL_LABEL,
  getUnitStatus,
  unitShortDesignation,
} from './format';

export type SuggestionTone = UnitType | 'formation' | 'post';

export interface CommandSuggestion {
  key: string;
  kind: 'unit' | 'formation' | 'post';
  /** 下拉中显示的标题，也是填入命令的文本（如 3师2营 / 3师各部 / C集团）。 */
  label: string;
  insertText: string;
  /** 第二行说明：兵种/位置/状态，或建制/阵地说明。 */
  detail: string;
  /** 右侧徽标：全军短番号（如 8营）或单位数。 */
  badge: string;
  icon: string;
  tone: SuggestionTone;
}

interface Candidate extends CommandSuggestion {
  score: number;
  kindOrder: number;
  typeOrder: number;
}

export interface SuggestionContext {
  /** 归一化后的查询（大写、去空白、中文数字转阿拉伯数字）。 */
  query: string;
  /** 原始输入片段（保留用户写法，用于提示）。 */
  raw: string;
  /** 子句中待替换片段的起止下标（含“令”等可选前缀）。 */
  start: number;
  end: number;
}

const CN_DIGIT: Record<string, string> = {
  零: '0',
  一: '1',
  二: '2',
  三: '3',
  四: '4',
  五: '5',
  六: '6',
  七: '7',
  八: '8',
  九: '9',
};

const PREFIX_RE = /^(?:再令|传令|电令|命令|派遣|然后|令|让|请|派|调|着|给)\s*/;

const ACTION_RE = new RegExp(
  [...ACTION_WORDS]
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|'),
);

function normalizeQuery(text: string): string {
  return text
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[零一二三四五六七八九]/g, (ch) => CN_DIGIT[ch] ?? ch);
}

/**
 * 从当前输入中提取“正在输入的部队/集团片段”。
 * 只处理最后一个子句；一旦该子句已经写了行动词（进攻/防守/转移…），返回 null（不再提示，避免遮挡预览）。
 */
export function getSuggestionContext(input: string): SuggestionContext | null {
  const lastSep = Math.max(
    input.lastIndexOf('；'),
    input.lastIndexOf(';'),
    input.lastIndexOf('。'),
    input.lastIndexOf('\n'),
  );
  const clauseStart = lastSep + 1;
  let clause = input.slice(clauseStart);
  if (ACTION_RE.test(clause)) return null;

  // 忽略开头空白；兼容旧写法“令/命令/请…”，补全时会把整个子句前缀一起替换掉（不再保留“令”）。
  clause = clause.trimStart();
  let changed = true;
  while (changed) {
    changed = false;
    const match = PREFIX_RE.exec(clause);
    if (match && match[0].length > 0) {
      clause = clause.slice(match[0].length);
      changed = true;
    }
  }

  const raw = clause.trim();
  if (!raw) return null;
  return { query: normalizeQuery(raw), raw, start: clauseStart, end: input.length };
}

/** 把选中的建议填回输入（替换当前子句的番号片段；保留前面的命令与末尾空格）。 */
export function applySuggestion(input: string, suggestion: Pick<CommandSuggestion, 'insertText'>): string {
  const ctx = getSuggestionContext(input);
  if (!ctx) return `${suggestion.insertText} `;
  const before = input.slice(0, ctx.start);
  const after = input.slice(ctx.end).trimStart();
  return `${before}${suggestion.insertText}${after ? ` ${after}` : ' '}`;
}

const TYPE_ORDER: Record<UnitType, number> = {
  commander: 0,
  division: 1,
  regiment: 2,
  battalion: 3,
  platoon: 4,
};

function matchScore(query: string, keys: string[]): number {
  const qDigits = query.replace(/[^0-9]/g, '');
  let best = 0;
  for (const key of keys) {
    if (!key) continue;
    if (key === query) {
      best = Math.max(best, 160);
    } else if (key.startsWith(query)) {
      best = Math.max(best, 110);
    } else if (key.includes(query)) {
      best = Math.max(best, 70);
    }
    if (qDigits) {
      const kDigits = key.replace(/[^0-9]/g, '');
      if (kDigits) {
        if (kDigits === qDigits) best = Math.max(best, 150);
        else if (kDigits.startsWith(qDigits)) best = Math.max(best, 100);
        else if (kDigits.includes(qDigits)) best = Math.max(best, 60);
      }
    }
  }
  return best;
}

function unitCandidate(unit: Unit): { suggestion: CommandSuggestion; keys: string[]; typeOrder: number } {
  const short = unitShortDesignation(unit);
  const cell = coordToKey(unit.cell);
  const status = getUnitStatus(unit);
  const local = unit.type === 'platoon' ? '' : unit.localName;
  const fullDigits = unit.name.replace(/[^0-9]/g, '');
  const shortDigits = short.replace(/[^0-9]/g, '');
  const keys = [unit.name, short, local, fullDigits, shortDigits].filter(Boolean);
  return {
    keys,
    typeOrder: TYPE_ORDER[unit.type],
    suggestion: {
      key: `unit:${unit.id}`,
      kind: 'unit',
      label: unit.name,
      insertText: unit.name,
      detail: `${TYPE_FULL_LABEL[unit.type]} · ${cell}区 · ${status.text}`,
      badge: short,
      icon: TYPE_CHAR[unit.type],
      tone: unit.type,
    },
  };
}

interface FormationSeed {
  label: string;
  base?: string;
  detail: string;
}

function formationSeeds(): FormationSeed[] {
  const seeds: FormationSeed[] = [];
  for (const d of [1, 2, 3]) {
    seeds.push({ label: `${d}师各部`, base: `${d}师`, detail: '全师：师部、团部、营、排' });
    seeds.push({ label: `${d}师各营`, base: `${d}师`, detail: '全师 3 个营' });
    seeds.push({ label: `${d}师各排`, base: `${d}师`, detail: '全师 3 个排，适合前出侦察' });
  }
  for (const d of [1, 2, 3]) {
    for (const local of [1, 2, 3]) {
      seeds.push({ label: `${d}师${local}团各部`, base: `${d}师${local}团`, detail: '整团：团部、营、排' });
      seeds.push({ label: `${d}师${local}营各部`, base: `${d}师${local}营`, detail: '整营：营部 + 配属排' });
    }
  }
  seeds.push({ label: '所有排', detail: '全军 9 个排' });
  seeds.push({ label: '所有营', detail: '全军 9 个营（不含配属排）' });
  seeds.push({ label: '全军', base: '全军', detail: '除司令官外全部单位' });
  return seeds;
}

const FORMATION_SEEDS = formationSeeds();

/** 解析建制当前存活单位；返回 null 表示该建制已无存活单位（不展示）。 */
function resolveFormation(state: GameState, label: string): Unit[] | null {
  const ids = resolveSelector(label, 'blue').unitIds;
  const alive = ids
    .map((id) => state.units[id])
    .filter((u): u is Unit => Boolean(u) && u.side === 'blue' && u.strength > 0);
  return alive.length > 0 ? alive : null;
}

function postCandidate(post: PostPoint, count: number): { suggestion: CommandSuggestion; keys: string[] } {
  const cell = coordToKey(post.cell);
  return {
    keys: [post.id, `${post.id}集团`, post.name, `${post.id}点`, `${post.id}阵地`],
    suggestion: {
      key: `post:${post.id}`,
      kind: 'post',
      label: `${post.id}集团`,
      insertText: `${post.id}集团`,
      detail: `${post.name}（${cell}区）· 当前 ${count} 个单位，可整体调动`,
      badge: `${count} 单位`,
      icon: '阵',
      tone: 'post',
    },
  };
}

/**
 * 生成下拉建议（已按匹配度排序；最多 30 条）。
 * 输入为空、已写行动词、或没有匹配时返回空数组。
 */
export function buildCommandSuggestions(state: GameState, input: string): CommandSuggestion[] {
  const ctx = getSuggestionContext(input);
  if (!ctx || ctx.query.length === 0) return [];
  const query = ctx.query;

  const alive = state.unitIds
    .map((id) => state.units[id])
    .filter((u): u is Unit => Boolean(u) && u.side === 'blue' && u.strength > 0);

  const candidates: Candidate[] = [];

  for (const unit of alive) {
    const { suggestion, keys, typeOrder } = unitCandidate(unit);
    const score = matchScore(query, keys);
    if (score > 0) {
      candidates.push({ ...suggestion, score, kindOrder: 0, typeOrder });
    }
  }

  // 阵地集团：只列出当前有部队驻守的阵地（空阵地无法作为集团下令）。
  for (const post of POSTS) {
    const resident = alive.filter((u) => u.cell.col === post.cell.col && u.cell.row === post.cell.row);
    if (resident.length === 0) continue;
    const { suggestion, keys } = postCandidate(post, resident.length);
    const score = matchScore(query, keys);
    if (score > 0) {
      candidates.push({ ...suggestion, score, kindOrder: 1, typeOrder: 0 });
    }
  }

  for (const seed of FORMATION_SEEDS) {
    const members = resolveFormation(state, seed.label);
    if (!members) continue;
    const keys = [seed.label, seed.base ?? '', seed.label.replace(/[^0-9]/g, '')].filter(Boolean);
    const score = matchScore(query, keys);
    if (score <= 0) continue;
    candidates.push({
      key: `formation:${seed.label}`,
      kind: 'formation',
      label: seed.label,
      insertText: seed.label,
      detail: `${seed.detail} · 当前 ${members.length} 个单位`,
      badge: `${members.length} 单位`,
      icon: '部',
      tone: 'formation',
      score,
      kindOrder: 2,
      typeOrder: 0,
    });
  }

  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      a.kindOrder - b.kindOrder ||
      a.typeOrder - b.typeOrder ||
      a.label.localeCompare(b.label, 'zh-CN'),
  );

  const seen = new Set<string>();
  const out: CommandSuggestion[] = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.key)) continue;
    seen.add(candidate.key);
    const { score: _score, kindOrder: _kindOrder, typeOrder: _typeOrder, ...suggestion } = candidate;
    out.push(suggestion);
    if (out.length >= 30) break;
  }
  return out;
}
