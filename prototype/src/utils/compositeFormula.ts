/**
 * 复合指标：由已有指标按公式组合而成的指标（如“三优组”“人均产能”“同比增长率”）
 *
 * 写法：指标写在方括号内，如 [首年期交保费]；支持 ＋ － × ÷、括号、比较（≥ ≤ ＞ ＜ ＝ ≠）、且 / 或，以及下列函数：
 *   人数(条件)        统计范围内满足条件的人数（括号内的指标逐人计算）
 *   组数(条件)        统计范围内满足条件的营业组个数（括号内的指标逐组计算，可再嵌套 人数()）
 *   取大(a, b, …) / 取小(a, b, …)
 *   如果(条件, 数值1, 数值2)
 *   上年同期(x) / 上月(x) / 上期(x)
 *
 * 本文件只做三件事：解析与校验（单位、层级、写法）、生成中文口径说明、按示例值试算。
 * 统计谁、统计哪段时间仍在方案引用处选择；正式计算由计算引擎按公式执行。
 * 不依赖其他业务模块：指标的名称、单位由调用方通过 resolver 提供。
 */

/** 复合指标在 source.indicatorId 上的固定取值（不对应任何基础指标） */
export const COMPOSITE_ID = 'COMPOSITE';

export interface FormulaRef {
  id: string; name: string; unit: string; kind: 'base' | 'custom' | 'common';
  alias?: string;
  /** 来源说明：基础指标 / 总部下发 / 本机构 / 我的 */
  from?: string;
  result?: 'bool' | 'num';
  version?: number;
  /** 按组织统计的指标（达标营业组数等） */
  org?: boolean;
  /** 嵌套层数：基础指标与派生指标为 0，复合指标为 1 + 其组成指标的最大层数 */
  depth: number;
}
export type FormulaResolver = (name: string) => FormulaRef | undefined;

export interface FormulaIssue { level: 'error' | 'warn' | 'tip'; text: string }
export interface FormulaVar { key: string; name: string; shift: string; label: string; unit: string; result?: 'bool' | 'num' }
export const DETAIL_COUNTS = [
  { name: '件数', level: 'policy', label: '保单', key: '保单号', unit: '件', example: '件数([单件期交保费] ≥ 30000)' },
  { name: '网点数', level: 'outlet', label: '网点', key: '网点编号', unit: '个', example: '网点数([首年期交保费] ≥ 1000000)' },
  { name: '客户数', level: 'customer', label: '客户', key: '客户编号', unit: '户', example: '客户数([首年期交保费] ≥ 10000)' },
  { name: '场次数', level: 'event', label: '活动', key: '场次编号', unit: '场', example: '场次数([到场客户数] ≥ 30)' },
  { name: '项目数', level: 'project', label: '项目', key: '项目编号', unit: '个', example: '项目数()' },
  { name: '机构数', level: 'org', label: '机构', key: '机构编号', unit: '个', example: '机构数([首年期交保费] ≥ 1000000)' },
] as const;
export type DetailLevel = typeof DETAIL_COUNTS[number]['level'];
const detailCount = (name: string) => DETAIL_COUNTS.find(c => c.name === name);
export type FormulaCategory = '计数' | '运算' | '条件' | '数值处理' | '期间';

export interface FormulaAnalysis {
  ok: boolean; empty: boolean;
  issues: FormulaIssue[];
  /** 结果类型：数值 / 是否达标 */
  result?: 'num' | 'bool';
  unit: string;
  /** 中文口径说明 */
  text: string;
  refs: FormulaRef[];
  unknown: string[];
  vars: Record<Level, FormulaVar[]>;
  uses: { persons: boolean; groups: boolean; details: DetailLevel[] };
  ast?: Node;
}

export const FORMULA_FUNCS: { category: FormulaCategory; name: string; insert: string; usage: string; example: string }[] = [
  { category: '数值处理', name: '每满', insert: '每满(, )', usage: '每满(指标, 步长)：每满一个同单位的步长计1倍，未满不计', example: '每满([FYC], 3000)' },
  { category: '数值处理', name: '向下取整', insert: '向下取整()', usage: '向下取整(x)：取不大于 x 的最大整数，保留原单位', example: '向下取整([FYC])' },
  { category: '数值处理', name: '向上取整', insert: '向上取整()', usage: '向上取整(x)：取不小于 x 的最小整数，保留原单位', example: '向上取整([件数])' },
  { category: '数值处理', name: '四舍五入', insert: '四舍五入(, )', usage: '四舍五入(x, 位数)：在展示单位下保留0至8位小数，省略位数取整数', example: '四舍五入([FYC], 2)' },
  { category: '计数', name: '人数', insert: '人数()', usage: '人数(条件)：逐人判断条件，留空统计范围内所有人员', example: '人数([FYC] ≥ 3000)' },
  { category: '计数', name: '组数', insert: '组数()', usage: '组数(条件)：统计范围内满足条件的营业组个数，括号内的指标逐组计算', example: '组数(人数([FYC] ≥ 3000) ≥ 3)' },
  ...DETAIL_COUNTS.map(c => ({ category: '计数' as const, name: c.name, insert: c.name + '()', usage: '按' + c.key + '去重，可按单个' + c.label + '筛选', example: c.example })),
  { category: '数值处理', name: '取大', insert: '取大(, )', usage: '取大(a, b)：取其中较大的值', example: '取大([本月保费], [上月保费])' },
  { category: '数值处理', name: '取小', insert: '取小(, )', usage: '取小(a, b)：取其中较小的值，常用于封顶', example: '取小([达成率], 150%)' },
  { category: '运算', name: '合计', insert: '合计(, )', usage: '将同单位的多项数值相加', example: '合计([首年期交保费], [趸交保费])' },
  { category: '运算', name: '平均', insert: '平均(, )', usage: '对列出的同单位数值取算术平均', example: '平均([FYC], 上月([FYC]))' },
  { category: '条件', name: '如果', insert: '如果(, , )', usage: '如果(条件, 数值1, 数值2)：条件满足取数值1，否则取数值2', example: '如果([出勤率] ≥ 80%, [FYC], 0)' },
  { category: '期间', name: '近N期合计', insert: '近N期合计(, 3)', usage: '本期与前面连续考核期的数值之和，包含本期', example: '近N期合计([FYC], 3)' },
  { category: '期间', name: '近N期平均', insert: '近N期平均(, 3)', usage: '本期与前面连续考核期的算术平均，包含本期', example: '近N期平均([FYC], 3)' },
  { category: '期间', name: '连续达标', insert: '连续达标(, 3)', usage: '含本期在内，每个考核期都满足同一条件', example: '连续达标([有效首年期交保费] ≥ 100000, 3)' },
  { category: '期间', name: '上年同期', insert: '上年同期()', usage: '上年同期(x)：统计期间向前推一年的取值', example: '([保费] － 上年同期([保费])) ÷ 上年同期([保费])' },
  { category: '期间', name: '上月', insert: '上月()', usage: '上月(x)：统计期间向前推一个月的取值', example: '[活动人力] － 上月([活动人力])' },
  { category: '期间', name: '上期', insert: '上期()', usage: '上期(x)：上一个统计期间的取值', example: '[保费] ÷ 上期([保费])' },
];
const FUNC_NAMES = FORMULA_FUNCS.map((f) => f.name).sort((a, b) => b.length - a.length);
const windowFunctions = new Set(['近N期合计', '近N期平均', '连续达标']);
const priorPeriod = (offset: number) => offset === 0 ? '' : offset === 1 ? '上期' : '前' + offset + '期';
const SHIFT_TEXT: Record<string, string> = { 上年同期: '上年同期', 上月: '上月', 上期: '上一期间' };

export const FORMULA_TEMPLATES: { label: string; text: string; note: string }[] = [
  { label: '大单件数', text: '件数([单件期交保费] ≥ 30000)', note: '逐张判断承保保单的期交保费' },
  { label: '百万网点', text: '网点数([首年期交保费] ≥ 1000000)', note: '逐网点累计期交保费，数出达标的网点' },
  { label: '件均保费', text: '[首年期交保费] ÷ 件数()', note: '保费与件数须来自同一批保单' },
  { label: '超额部分', text: '取大([首年期交保费] － 100000, 0)', note: '仅计入超出门槛的金额' },
  { label: '完整倍数', text: '每满([FYC], 3000)', note: '每满3000元FYC计1倍' },
  { label: '同时达标', text: '[指标A] ≥ 数值 且 [指标B] ≥ 数值', note: '多项条件同时满足，结果为是否达标' },
  { label: '达标人数', text: '人数([指标A] ≥ 数值)', note: '如“鑫人力”：某项业绩达到门槛的人数' },
  { label: '达标组数', text: '组数(人数([FYC] ≥ 3000) ≥ 3)', note: '如“三优组”：达标人数不少于 3 人的营业组个数' },
  { label: '人均', text: '[业绩指标] ÷ [人力指标]', note: '如人均产能、人均件数' },
  { label: '达成率', text: '[实际指标] ÷ [目标指标]', note: '两个同单位指标相除，结果为比率' },
  { label: '连续三期达标', text: '连续达标([有效首年期交保费] ≥ 100000, 3)', note: '当期和前两期须分别达标' },
  { label: '环比增长率', text: '([首年期交保费] － 上期([首年期交保费])) ÷ 上期([首年期交保费])', note: '与上一考核期比较，上期值须非零' },
  { label: '同比增长率', text: '([指标A] － 上年同期([指标A])) ÷ 上年同期([指标A])', note: '较上年同期的增长比例' },
  { label: '多项合计', text: '[指标A] ＋ [指标B]', note: '同单位的指标相加' },
];

/* ------------------------------------------------------------------ */
/* 词法                                                                 */
/* ------------------------------------------------------------------ */

type Tok =
  | { t: 'num'; v: number; pct: boolean; raw: string }
  | { t: 'ref'; name: string }
  | { t: 'op'; v: '+' | '-' | '*' | '/' | '>=' | '<=' | '>' | '<' | '=' | '!=' | 'and' | 'or' }
  | { t: 'fn'; v: string }
  | { t: 'word'; v: string }
  | { t: 'lp' } | { t: 'rp' } | { t: 'comma' };

class FormulaError extends Error {}
const bad: (m: string) => never = (m) => { throw new FormulaError(m); };

const OP_MAP: [string, Extract<Tok, { t: 'op' }>['v']][] = [
  ['>=', '>='], ['≥', '>='], ['＞＝', '>='], ['<=', '<='], ['≤', '<='], ['＜＝', '<='], ['!=', '!='], ['≠', '!='], ['<>', '!='], ['==', '='],
  ['&&', 'and'], ['||', 'or'], ['并且', 'and'], ['或者', 'or'], ['且', 'and'], ['或', 'or'],
  ['+', '+'], ['＋', '+'], ['-', '-'], ['－', '-'], ['—', '-'], ['–', '-'], ['*', '*'], ['×', '*'], ['＊', '*'], ['/', '/'], ['÷', '/'], ['／', '/'],
  ['>', '>'], ['＞', '>'], ['<', '<'], ['＜', '<'], ['=', '='], ['＝', '='],
];

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  const multiArg = new Set(['取大', '取小', '如果', '每满', '四舍五入']);
  const commasSeparate: boolean[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (ch === '[' || ch === '【') {
      const rest = src.slice(i + 1).search(/[\]】]/);
      const j = rest < 0 ? -1 : i + 1 + rest;
      if (j < 0) bad(`指标名称缺少右方括号：“${src.slice(i, i + 12)}…”`);
      const name = src.slice(i + 1, j).trim();
      if (!name) bad('方括号内请填写指标名称');
      out.push({ t: 'ref', name }); i = j + 1; continue;
    }
    if (ch === ']' || ch === '】') bad('多了一个右方括号 ]');
    if (ch === '(' || ch === '（') { const prev = out.at(-1); commasSeparate.push(prev?.t === 'fn' && multiArg.has(prev.v)); out.push({ t: 'lp' }); i += 1; continue; }
    if (ch === ')' || ch === '）') { commasSeparate.pop(); out.push({ t: 'rp' }); i += 1; continue; }
    if (ch === ',' || ch === '，' || ch === '、') { out.push({ t: 'comma' }); i += 1; continue; }
    // Multi-argument calls use commas as separators. A grouped literal there can be parenthesized, e.g. (1,000).
    const pattern = commasSeparate.at(-1) ? /^\d+(?:\.\d+)?/ : /^(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?/;
    const num = pattern.exec(src.slice(i));
    if (num) {
      let v = Number(num[0].replace(/,/g, '')); let raw = num[0].replace(/,/g, ''); i += num[0].length;
      let pct = false;
      if (src[i] === '%' || src[i] === '％') { pct = true; v /= 100; raw += '%'; i += 1; }
      else if (src[i] === '万') { v *= 10000; raw += '万'; i += 1; }
      else if (src[i] === '亿') { v *= 100000000; raw += '亿'; i += 1; }
      if (!Number.isFinite(v)) bad('数值超出支持范围');
      out.push({ t: 'num', v, pct, raw }); continue;
    }
    const fn = FUNC_NAMES.find((f) => src.startsWith(f, i));
    if (fn) { out.push({ t: 'fn', v: fn }); i += fn.length; continue; }
    const op = OP_MAP.find(([s]) => src.startsWith(s, i));
    if (op) { out.push({ t: 'op', v: op[1] }); i += op[0].length; continue; }
    const word = /^[一-龥A-Za-z_][一-龥A-Za-z_0-9]*/.exec(src.slice(i));
    if (word) {
      // 词中夹着“且/或”时在该处断开（如“数值且”）
      const cut = word[0].search(/[且或]/);
      const w = cut > 0 ? word[0].slice(0, cut) : word[0];
      out.push({ t: 'word', v: w }); i += w.length; continue;
    }
    bad(`无法识别的符号“${ch}”`);
  }
  return out;
}

const OP_SHOW: Record<string, string> = { '+': '＋', '-': '－', '*': '×', '/': '÷', '>=': '≥', '<=': '≤', '>': '>', '<': '<', '=': '＝', '!=': '≠', and: '且', or: '或' };

/** 规范写法：统一符号与空格，用于保存与口径比较；无法解析时原样返回 */
export function normalizeFormula(src: string): string {
  let toks: Tok[];
  try { toks = tokenize(src); } catch { return src.trim(); }
  let out = '';
  toks.forEach((t, i) => {
    const prev = toks[i - 1];
    const s = t.t === 'num' ? t.raw : t.t === 'ref' ? `[${t.name}]` : t.t === 'op' ? OP_SHOW[t.v] : t.t === 'fn' || t.t === 'word' ? t.v : t.t === 'lp' ? '(' : t.t === 'rp' ? ')' : ',';
    const tight = !prev || prev.t === 'lp' || t.t === 'rp' || t.t === 'comma' || (t.t === 'lp' && prev.t === 'fn');
    out += (tight ? '' : ' ') + s;
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* 语法                                                                 */
/* ------------------------------------------------------------------ */

type Node =
  | { k: 'num'; v: number; pct: boolean; raw: string }
  | { k: 'ref'; name: string }
  | { k: 'bin'; op: Extract<Tok, { t: 'op' }>['v']; l: Node; r: Node }
  | { k: 'neg'; x: Node }
  | { k: 'call'; fn: string; args: Node[]; percentageInput?: boolean };

function parse(toks: Tok[]): Node {
  let p = 0;
  const peek = () => toks[p];
  const isOp = (...v: string[]) => { const t = peek(); return !!t && t.t === 'op' && v.includes(t.v); };
  const show = (t: Tok | undefined) => (!t ? '公式结尾' : t.t === 'num' ? t.raw : t.t === 'ref' ? `[${t.name}]` : t.t === 'op' ? OP_SHOW[t.v] : t.t === 'fn' || t.t === 'word' ? t.v : t.t === 'lp' ? '(' : t.t === 'rp' ? ')' : '，');
  const binary = (next: () => Node, ...ops: string[]) => () => {
    let l = next();
    while (isOp(...ops)) { const op = (toks[p++] as Extract<Tok, { t: 'op' }>).v; if (!peek()) bad(`“${OP_SHOW[op]}”后面缺少内容`); l = { k: 'bin', op, l, r: next() }; }
    return l;
  };
  const primary = (): Node => {
    const t = peek();
    if (!t) bad('公式不完整，末尾缺少内容');
    if (t.t === 'num') { p += 1; return { k: 'num', v: t.v, pct: t.pct, raw: t.raw }; }
    if (t.t === 'ref') { p += 1; return { k: 'ref', name: t.name }; }
    if (t.t === 'lp') {
      p += 1; const x = or();
      if (peek()?.t !== 'rp') bad('括号没有配对：缺少右括号 )');
      p += 1; return x;
    }
    if (t.t === 'fn') {
      p += 1;
      if (peek()?.t !== 'lp') bad(`“${t.v}”后面应紧跟括号，如 ${FORMULA_FUNCS.find((f) => f.name === t.v)!.example}`);
      p += 1;
      const args: Node[] = [];
      if (peek()?.t === 'rp' && (detailCount(t.v) || t.v === '人数' || t.v === '组数')) { p++; return { k: 'call', fn: t.v, args }; }
      if (peek()?.t === 'rp') bad(`${t.v}() 括号内还没有内容。${FORMULA_FUNCS.find((f) => f.name === t.v)!.usage}`);
      for (;;) {
        if (peek()?.t === 'comma' || peek()?.t === 'rp') bad(`${t.v}() 的参数没有填完整。${FORMULA_FUNCS.find((f) => f.name === t.v)!.usage}`);
        args.push(or());
        if (peek()?.t === 'comma') { p += 1; continue; }
        if (peek()?.t === 'rp') { p += 1; break; }
        bad(`${t.v}() 缺少右括号 )`);
      }
      return { k: 'call', fn: t.v, args };
    }
    if (t.t === 'word') bad(t.v === '数值' ? '请把“数值”替换为具体数字，如 3000、80%' : `WORD:${t.v}`);
    if (t.t === 'op' && t.v === '-') { p += 1; return { k: 'neg', x: primary() }; }
    return bad(`“${show(t)}”的位置不对：这里应是指标、数字或括号`);
  };
  const mul = binary(primary, '*', '/');
  const add = binary(mul, '+', '-');
  const cmp = binary(add, '>=', '<=', '>', '<', '=', '!=');
  const and = binary(cmp, 'and');
  const or: () => Node = binary(and, 'or');
  const root = or();
  if (p < toks.length) {
    const t = peek();
    if (t.t === 'rp') bad('括号没有配对：多了一个右括号 )');
    if (t.t === 'word') bad(t.v === '数值' ? '请把“数值”替换为具体数字，如 3000、80%' : `WORD:${t.v}`);
    bad(`“${show(t)}”前面缺少运算符号（＋ － × ÷、比较符号或 且 / 或）`);
  }
  return root;
}

/* ------------------------------------------------------------------ */
/* 校验与口径说明                                                       */
/* ------------------------------------------------------------------ */

type T = { k: 'num'; unit: string | null; pct?: boolean; v?: number } | { k: 'bool' };
type Level = 'top' | 'group' | 'person' | DetailLevel;
const blankVars = (): FormulaAnalysis['vars'] => ({ top: [], group: [], person: [], policy: [], outlet: [], customer: [], event: [], project: [], org: [] });
const fmt = (v: number) => (Number.isInteger(v) ? v.toLocaleString('en-US') : String(Math.round(v * 10000) / 10000));
const CMP_TEXT: Record<string, string> = { '>=': '不低于', '<=': '不超过', '>': '高于', '<': '低于', '=': '等于', '!=': '不等于' };
const PREC: Record<string, number> = { or: 1, and: 2, '>=': 3, '<=': 3, '>': 3, '<': 3, '=': 3, '!=': 3, '+': 4, '-': 4, '*': 5, '/': 5 };
const varKey = (shift: string, name: string) => `${shift}|${name}`;

const blank = (issues: FormulaIssue[] = [], empty = false): FormulaAnalysis => ({ ok: false, empty, issues, unit: '', text: '', refs: [], unknown: [], vars: blankVars(), uses: { persons: false, groups: false, details: [] } });

export function analyzeFormula(src: string, resolve: FormulaResolver): FormulaAnalysis {
  if (!src.trim()) return blank([], true);
  let ast: Node;
  try { ast = parse(tokenize(src)); } catch (e) {
    if (!(e instanceof FormulaError)) throw e;
    const m = /^WORD:(.+)$/.exec(e.message);
    if (!m) return blank([{ level: 'error', text: e.message }]);
    const hit = resolve(m[1]);
    return blank([{ level: 'error', text: hit ? `指标请写在方括号内：[${m[1]}]` : `无法识别“${m[1]}”。指标请写在方括号内，如 [${m[1]}]；可从下方分类选择函数` }]);
  }
  const issues: FormulaIssue[] = [];
  const err = (text: string) => { if (!issues.some((x) => x.text === text)) issues.push({ level: 'error', text }); };
  const warn = (text: string) => { if (!issues.some((x) => x.text === text)) issues.push({ level: 'warn', text }); };
  const refs = new Map<string, FormulaRef>(); const unknown: string[] = [];
  const vars: FormulaAnalysis['vars'] = blankVars();
  const uses: FormulaAnalysis['uses'] = { persons: false, groups: false, details: [] };
  const NUM: T = { k: 'num', unit: null };
  const unitOf = (t: T) => (t.k === 'num' ? t.unit : null);
  const needNum = (t: T, where: string) => { if (t.k === 'bool') err(`${where}应为数值，而不是判定条件；如需按是否达标取不同数值，请用 如果(条件, 数值1, 数值2)`); };

  const infer = (n: Node, level: Level, shift: string): T => {
    if (n.k === 'num') return { k: 'num', unit: n.pct ? '%' : null, pct: n.pct, v: n.v };
    if (n.k === 'ref') {
      const r = resolve(n.name);
      if (!r) { if (!unknown.includes(n.name)) unknown.push(n.name); return NUM; }
      refs.set(n.name, r);
      if (r.depth >= 2) err(`「${r.name}」本身已是由复合指标组合而成，复合指标最多嵌套两层，请改为直接引用其组成指标`);
      if (level === 'person' && r.org) warn(`「${r.name}」是按组织统计的指标，放在 人数() 内逐人判断通常没有意义`);
      const key = varKey(shift, r.name);
      if (!vars[level].some((v) => v.key === key)) vars[level].push({ key, name: r.name, shift, label: shift ? `${r.name}（${SHIFT_TEXT[shift] ?? shift}）` : r.name, unit: r.unit, result: r.result });
      return r.result === 'bool' ? { k: 'bool' } : { k: 'num', unit: r.unit || null };
    }
    if (n.k === 'neg') { const t = infer(n.x, level, shift); needNum(t, '负号后面'); return t.k === 'num' ? { k: 'num', unit: t.unit } : NUM; }
    if (n.k === 'bin') {
      const l = infer(n.l, level, shift); const r = infer(n.r, level, shift);
      const sym = OP_SHOW[n.op];
      if (n.op === 'and' || n.op === 'or') {
        if (l.k !== 'bool' || r.k !== 'bool') err(`“${sym}”两边都应是判定条件，如 [指标A] ≥ 100 ${sym} [指标B] ≥ 2`);
        return { k: 'bool' };
      }
      needNum(l, `“${sym}”左边`); needNum(r, `“${sym}”右边`);
      const lu = unitOf(l); const ru = unitOf(r);
      if (PREC[n.op] === 3) {
        if (lu && ru && lu !== ru) err(`比较的两边单位不同（${lu} 与 ${ru}），不能直接比较`);
        const ratioSide = lu === '%' ? r : ru === '%' ? l : undefined;
        if (ratioSide && ratioSide.k === 'num' && ratioSide.unit === null && !ratioSide.pct && ratioSide.v != null && ratioSide.v > 1) warn(`比较的一边是比率，“${fmt(ratioSide.v)}”是否应写作 ${fmt(ratioSide.v)}%？`);
        const plain = lu && lu !== '%' ? r : ru && ru !== '%' ? l : undefined;
        if (plain && plain.k === 'num' && plain.pct) warn(`比较的一边单位是“${lu && lu !== '%' ? lu : ru}”，另一边写的是百分比，请确认`);
        return { k: 'bool' };
      }
      if (n.op === '+' || n.op === '-') {
        if (lu && ru && lu !== ru) err(`单位不同（${lu} 与 ${ru}）的指标不能相${n.op === '+' ? '加' : '减'}`);
        else if (n.op === '+' && lu === '%' && ru === '%') warn('两个比率直接相加通常没有业务含义，请确认');
        return { k: 'num', unit: lu ?? ru };
      }
      if (n.op === '*') {
        if (lu && ru && lu !== '%' && ru !== '%') { warn(`两个带单位的指标相乘（${lu} × ${ru}），请确认业务含义`); return { k: 'num', unit: `${lu}·${ru}` }; }
        return { k: 'num', unit: lu && lu !== '%' ? lu : ru && ru !== '%' ? ru : lu ?? ru };
      }
      // 除
      if (r.k === 'num' && r.v === 0) err('除数不能为 0');
      if (lu && ru) return { k: 'num', unit: lu === ru ? '%' : ru === '%' ? lu : `${lu}/${ru}` };
      if (!lu && ru) { if (ru !== '%') warn(`用数字除以带单位的指标（${ru}），请确认业务含义`); return { k: 'num', unit: null }; }
      return { k: 'num', unit: lu };
    }
    // 函数
    const a = n.args;
    const argc = (min: number, max = min) => { if (a.length < min || a.length > max) err(`${n.fn}() 应填 ${min === max ? min : `${min} 个以上`}${min === max ? ' 个' : ''}参数，现在是 ${a.length} 个。${FORMULA_FUNCS.find((f) => f.name === n.fn)!.usage}`); };
    if (n.fn === '每满') {
      argc(2);
      const types = a.map((x, i) => { const t = infer(x, level, shift); needNum(t, '每满() 第' + (i+1) + '项'); return t; });
      const step = a[1];
      if (step?.k === 'num' && step.v <= 0 || step?.k === 'neg' && step.x.k === 'num') err('每满() 的步长须大于零');
      if (types.length >= 2 && unitOf(types[0]) && unitOf(types[1]) && unitOf(types[0]) !== unitOf(types[1])) err('每满() 的指标与步长须使用相同单位');
      return { k:'num', unit:'倍' };
    }
    if (['四舍五入','向下取整','向上取整'].includes(n.fn)) {
      argc(1, n.fn === '四舍五入' ? 2 : 1);
      const t = a[0] ? infer(a[0], level, shift) : NUM;
      n.percentageInput = unitOf(t) === '%';
      needNum(t, n.fn + '() 的取值');
      if (a[1] && (a[1].k !== 'num' || a[1].pct || !Number.isInteger(a[1].v) || a[1].v < 0 || a[1].v > 8)) err('小数位数须为0至8之间的整数');
      return t;
    }
    const detail = detailCount(n.fn);
    if (detail) {
      argc(0, 1);
      if (level !== 'top' || shift) err(`${n.fn}() 须在当前期间按${detail.label}独立统计`);
      if (!uses.details.includes(detail.level)) uses.details.push(detail.level);
      if (a[0] && infer(a[0], detail.level, shift).k !== 'bool') err(`${n.fn}() 中请填写逐${detail.label}判断的条件`);
      return { k: 'num', unit: detail.unit };
    }
    if (n.fn === '人数' || n.fn === '组数') {
      if (DETAIL_COUNTS.some(c => c.level === level)) err('明细计数中请引用已按该对象汇总的指标，不能直接嵌套人员或营业组计数');
      argc(0, 1);
      if (n.fn === '人数') { if (level === 'person') err('人数() 内不能再嵌套 人数()'); uses.persons = true; }
      else { if (level !== 'top') err('组数() 只能写在最外层，不能放在 人数() 或另一个 组数() 内'); uses.groups = true; }
      if (shift) err(`${n.fn}() 不能放在 ${shift}() 内，请把 ${shift}() 写在括号里的指标上`);
      const t = a[0] ? infer(a[0], n.fn === '人数' ? 'person' : 'group', shift) : NUM;
      if (a[0] && t.k !== 'bool') err(`${n.fn}() 括号内应是判定条件，如 ${FORMULA_FUNCS.find((f) => f.name === n.fn)!.example}`);
      a.slice(1).forEach((x) => infer(x, level, shift));
      return { k: 'num', unit: n.fn === '人数' ? '人' : '个' };
    }
    if (['取大', '取小', '合计', '平均'].includes(n.fn)) {
      argc(2, 9);
      const ts = a.map((x, i) => { const t = infer(x, level, shift); needNum(t, `${n.fn}() 的第 ${i + 1} 个参数`); return t; });
      const us = [...new Set(ts.map(unitOf).filter((u): u is string => !!u))];
      if (us.length > 1) err(`${n.fn}() 各项的单位不同（${us.join(' 与 ')}），请使用同单位的数值`);
      return { k: 'num', unit: us[0] ?? null };
    }
    if (n.fn === '如果') {
      argc(3);
      const c = a[0] ? infer(a[0], level, shift) : NUM;
      if (c.k !== 'bool') err('如果() 的第 1 个参数应是判定条件，如 如果([出勤率] ≥ 80%, [FYC], 0)');
      const x = a[1] ? infer(a[1], level, shift) : NUM; const y = a[2] ? infer(a[2], level, shift) : NUM;
      needNum(x, '如果() 的第 2 个参数'); needNum(y, '如果() 的第 3 个参数');
      const xu = unitOf(x); const yu = unitOf(y);
      if (xu && yu && xu !== yu) err(`如果() 两种结果的单位不同（${xu} 与 ${yu}）`);
      a.slice(3).forEach((z) => infer(z, level, shift));
      return { k: 'num', unit: xu ?? yu };
    }
    if (windowFunctions.has(n.fn)) {
      argc(2);
      const count = a[1];
      if (shift) { err(n.fn + '() 与其他期间函数不能嵌套'); return NUM; }
      if (!count || count.k !== 'num' || count.pct || !Number.isInteger(count.v) || count.v < 1 || count.v > 36) {
        err(n.fn + '() 第2项须填1至36之间的整数期数');
        return NUM;
      }
      const containsPeriod = (node: Node): boolean => node.k === 'call'
        ? windowFunctions.has(node.fn) || node.fn in SHIFT_TEXT || !!detailCount(node.fn) || ['组数','人数'].includes(node.fn) || node.args.some(containsPeriod)
        : node.k === 'bin' ? containsPeriod(node.l) || containsPeriod(node.r) : node.k === 'neg' && containsPeriod(node.x);
      if (a[0] && containsPeriod(a[0])) { err('连续期间内请使用本期指标或判定式，不能嵌套期间函数或明细计数'); return NUM; }
      let type: T = NUM;
      for (let i = 0; i < count.v && a[0]; i++) type = infer(a[0], level, priorPeriod(i));
      if (n.fn === '连续达标') {
        if (type.k !== 'bool') err('连续达标() 第1项须填写判定条件');
        return { k:'bool' };
      }
      needNum(type, n.fn + '() 第1项');
      return type;
    }
    // 上年同期 / 上月 / 上期
    argc(1);
    if (shift) err(`${shift}() 与 ${n.fn}() 不能套在一起使用`);
    const t = a[0] ? infer(a[0], level, n.fn) : NUM;
    a.slice(1).forEach((x) => infer(x, level, shift));
    return t;
  };

  const say = (n: Node, shift: string, otherUnit?: string | null): string => {
    if (n.k === 'num') return `${n.pct ? `${fmt(n.v * 100)}%` : fmt(n.v)}${otherUnit && otherUnit !== '%' && !n.pct ? ` ${otherUnit}` : ''}`;
    if (n.k === 'ref') return `${shift ? `${SHIFT_TEXT[shift] ?? shift}的` : ''}「${n.name}」`;
    if (n.k === 'neg') return `－${say(n.x, shift)}`;
    if (n.k === 'bin') {
      const wrap = (c: Node, right: boolean) => { const s = say(c, shift); return c.k === 'bin' && (PREC[c.op] < PREC[n.op] || (right && PREC[c.op] === PREC[n.op] && (n.op === '-' || n.op === '/'))) ? `（${s}）` : s; };
      if (n.op === 'and' || n.op === 'or') return `${wrap(n.l, false)}，${n.op === 'and' ? '且' : '或'}${wrap(n.r, true)}`;
      if (PREC[n.op] === 3) {
        const lu = unitGuess(n.l); const ru = unitGuess(n.r);
        return `${say(n.l, shift, ru)}${CMP_TEXT[n.op]} ${say(n.r, shift, lu)}`;
      }
      return `${wrap(n.l, false)} ${OP_SHOW[n.op]} ${wrap(n.r, true)}`;
    }
    const a = n.args.map((x) => say(x, n.fn in SHIFT_TEXT ? n.fn : shift));
    if (n.fn === '每满') return `${a[0]}每满 ${n.args[1] ? say(n.args[1], shift, unitGuess(n.args[0])) : ''} 计1倍`;
    if (n.fn === '四舍五入') return `${a[0]}四舍五入至${a[1] ?? '0'}位小数`;
    if (n.fn === '向下取整' || n.fn === '向上取整') return `${a[0]}${n.fn}`;
    if (n.fn === '人数' && !a.length) return '统计范围内的人员数';
    if (n.fn === '组数' && !a.length) return '统计范围内的营业组数';
    if (n.fn === '人数') return `满足“${a[0] ?? ''}”的人数`;
    const detail = detailCount(n.fn);
    if (detail) return `${a.length ? '满足“' + a[0] + '”的' : '统计范围内的'}${detail.label}数（按${detail.key}计一次）`;
    if (n.fn === '合计' || n.fn === '平均') return a.join('、') + (n.fn === '合计' ? '的合计' : '的算术平均');
    if (n.fn === '组数') return `满足“${(a[0] ?? '').replace(/满足“([^”]*)”的人数/g, '$1的人数')}”的营业组个数`;
    if (n.fn === '取大') return `${a.join('、')} 中的较大值`;
    if (n.fn === '取小') return `${a.join('、')} 中的较小值`;
    if (windowFunctions.has(n.fn)) return `含本期在内的连续 ${a[1]} 个考核期，${n.fn === '连续达标' ? '各期均满足' : n.fn === '近N期合计' ? '合计' : '平均'}：${a[0]}`;
    if (n.fn === '如果') return `若${a[0] ?? ''}，取 ${a[1] ?? ''}，否则取 ${a[2] ?? ''}`;
    return a[0] ?? '';
  };
  /** 比较时给数字补单位用：只看直接是指标或“人数/组数”的一边 */
  const unitGuess = (n: Node): string | null => (n.k === 'ref' ? resolve(n.name)?.unit || null : n.k === 'call' && n.fn === '人数' ? '人' : n.k === 'call' && detailCount(n.fn) ? detailCount(n.fn)!.unit : n.k === 'call' && n.fn === '组数' ? '个' : n.k === 'call' && n.fn in SHIFT_TEXT && n.args[0] ? unitGuess(n.args[0]) : null);

  const t = infer(ast, 'top', '');
  issues.unshift(...unknown.map(name => ({
    level: 'error' as const,
    text: /^(指标|业绩指标|人力指标|实际指标|目标指标)[A-Z]?$/.test(name)
      ? `请把 [${name}] 替换为实际的指标`
      : `未找到可用指标「${name}」，请从联想列表中选择，或检查名称`,
  })));
  if (!refs.size && !unknown.length && !uses.details.length && !uses.persons && !uses.groups) err('公式中还没有引用指标，请至少引用一个指标（写在方括号内）');
  if (refs.size === 1 && !unknown.length && ast.k === 'ref') err('公式只引用了一个指标、没有任何计算，请直接使用该指标');
  if (uses.persons || uses.groups) issues.push({ level: 'tip', text: `公式含 ${[uses.groups ? '组数()' : '', uses.persons ? '人数()' : ''].filter(Boolean).join('、')}，在方案中引用时统计范围应选团队或机构（如直辖组、所辖部、本机构）；选“本人”时结果只会是 0 或 1。` });
  const result = t.k === 'bool' ? 'bool' as const : 'num' as const;
  const unit = t.k === 'num' ? t.unit ?? '' : '';
  const body = say(ast, '');
  const text = result === 'bool' ? `判定条件：${body}。满足时记为达标（取值 1），否则取值 0。` : `${body}。`;
  return { ok: !issues.some((x) => x.level === 'error'), empty: false, issues, result, unit, text, refs: [...refs.values()], unknown, vars, uses, ast };
}

/* ------------------------------------------------------------------ */
/* 代入试算                                                             */
/* ------------------------------------------------------------------ */

export interface TrialPerson { name: string; group: string; vals: Record<string, number | null | undefined> }
export type EntityValues = Record<string, Record<string, number | null | undefined>>;
export interface TrialEnv { detailVals?: Partial<Record<DetailLevel, EntityValues>>; outletVals?: EntityValues; top: Record<string, number | null | undefined>; groupVals: Record<string, Record<string, number | null | undefined>>; persons: TrialPerson[] }
class Missing extends Error {}

// Decimal inputs at a step boundary can differ from the nearest integer by one floating-point unit.
function stableQuotient(value: number): number {
  const integer = Math.round(value);
  return Math.abs(value - integer) <= Number.EPSILON * Math.max(1, Math.abs(value)) ? integer : value;
}

/** 按示例值计算；示例值未填齐时返回 undefined。比率类指标的示例值按百分数填写（如 85 表示 85%） */
export function evalFormula(a: FormulaAnalysis, env: TrialEnv, unitOfVar: (name: string) => string): { value?: number; text: string; error?: boolean } | undefined {
  if (!a.ok || !a.ast) return undefined;
  type Cur = { level: 'top' } | { level: 'detail'; entity: DetailLevel; vals: EntityValues[string] } | { level: 'group'; g: string } | { level: 'person'; g: string; p: TrialPerson };
  const groups = [...new Set([...Object.keys(env.groupVals), ...env.persons.map((p) => p.group)])];
  const read = (name: string, shift: string, cur: Cur): number => {
    const key = varKey(shift, name);
    const v = cur.level === 'top' ? env.top[key] : cur.level === 'detail' ? cur.vals[key] : cur.level === 'group' ? env.groupVals[cur.g]?.[key] : cur.p.vals[key];
    if (v == null || Number.isNaN(v)) throw new Missing();
    return unitOfVar(name) === '%' ? v / 100 : v;
  };
  const run = (n: Node, cur: Cur, shift: string): number => {
    if (n.k === 'num') return n.v;
    if (n.k === 'ref') return read(n.name, shift, cur);
    if (n.k === 'neg') return -run(n.x, cur, shift);
    if (n.k === 'bin') {
      if (n.op === 'and') return run(n.l, cur, shift) && run(n.r, cur, shift) ? 1 : 0;
      if (n.op === 'or') return run(n.l, cur, shift) || run(n.r, cur, shift) ? 1 : 0;
      const l = run(n.l, cur, shift); const r = run(n.r, cur, shift);
      switch (n.op) {
        case '+': return l + r; case '-': return l - r; case '*': return l * r;
        case '/': if (r === 0) throw new RangeError('除数为0，无法计算'); return l / r;
        case '>=': return l >= r ? 1 : 0; case '<=': return l <= r ? 1 : 0; case '>': return l > r ? 1 : 0; case '<': return l < r ? 1 : 0;
        case '=': return l === r ? 1 : 0; default: return l !== r ? 1 : 0;
      }
    }
    if (n.fn === '每满') {
      const value = run(n.args[0], cur, shift), step = run(n.args[1], cur, shift);
      if (step <= 0) throw new RangeError('步长须大于0，无法计算');
      return Math.max(0, Math.floor(stableQuotient(value / step)));
    }
    if (['四舍五入','向下取整','向上取整'].includes(n.fn)) {
      const value = run(n.args[0], cur, shift);
      const digits = n.args[1]?.k === 'num' ? n.args[1].v : 0;
      const scale = 10 ** digits * (n.percentageInput ? 100 : 1);
      const scaled = stableQuotient(value * scale);
      if (n.fn === '向上取整') return Math.ceil(scaled)/scale;
      if (n.fn === '向下取整') return Math.floor(scaled)/scale;
      return Math.sign(value) * Math.round(stableQuotient(Math.abs(value) * scale * 2) / 2) / scale;
    }
    if (n.fn === '人数') {
      const list = cur.level === 'group' ? env.persons.filter((p) => p.group === cur.g) : env.persons;
      return list.filter((p) => !n.args.length || run(n.args[0], { level: 'person', g: p.group, p }, shift)).length;
    }
    const detail = detailCount(n.fn);
    if (detail) {
      const rows = env.detailVals?.[detail.level] ?? (detail.level === 'outlet' ? env.outletVals : undefined);
      if (!rows) throw new Missing();
      return Object.values(rows).filter(vals => !n.args.length || run(n.args[0], { level: 'detail', entity: detail.level, vals }, shift)).length;
    }
    if (n.fn === '合计' || n.fn === '平均') {
      const sum = n.args.reduce((total, x) => total + run(x, cur, shift), 0);
      return n.fn === '平均' ? sum / n.args.length : sum;
    }
    if (n.fn === '组数') return groups.filter((g) => !n.args.length || run(n.args[0], { level: 'group', g }, shift)).length;
    if (n.fn === '取大') return Math.max(...n.args.map((x) => run(x, cur, shift)));
    if (n.fn === '取小') return Math.min(...n.args.map((x) => run(x, cur, shift)));
    if (n.fn === '如果') return run(n.args[0], cur, shift) ? run(n.args[1], cur, shift) : run(n.args[2], cur, shift);
    if (windowFunctions.has(n.fn) && n.args[1]?.k === 'num') {
      const count = n.args[1].v;
      const values = Array.from({length:count}, (_, i) => run(n.args[0], cur, priorPeriod(i)));
      if (n.fn === '连续达标') return values.every(Boolean) ? 1 : 0;
      const sum = values.reduce((a, b) => a + b, 0);
      return n.fn === '近N期平均' ? sum / count : sum;
    }
    return run(n.args[0], cur, n.fn);
  };
  try {
    const value = run(a.ast, { level: 'top' }, '');
    if (!Number.isFinite(value)) throw new RangeError('计算结果超出支持范围');
    const text = a.result === 'bool' ? (value ? '达标（取值 1）' : '未达标（取值 0）') : a.unit === '%' ? `${(value * 100).toLocaleString('en-US', { maximumFractionDigits: 8 })}%` : `${value.toLocaleString('en-US', { maximumFractionDigits: 8 })}${a.unit ? ` ${a.unit}` : ''}`;
    return { value, text };
  } catch (e) { if (e instanceof Missing) return undefined; if (e instanceof RangeError) return { error:true, text:e.message }; throw e; }
}
