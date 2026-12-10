/**
 * 奖励标准的档位结构与按档位生成的兑现名单。
 * 兑现清单、执行监控的达标人数、评价的档位分布都以这里读出的档位（档位数、档位金额或比例、业绩区间）为准：
 *   - 分档（tier）：逐档读取业绩区间与奖励金额或比例；
 *   - 条件（conditional）：逐条读取条件名称与奖励金额；
 *   - 固定（fixed）：统一标准，单价 × 数量或固定金额；
 *   - 其余读不出档位金额的，按“统一标准”或原档位数处理，不新增档位。
 * 本文件为纯函数，不依赖业务数据。
 */
import type { Scheme } from '@/types/scheme';

export interface RuleTier {
  label: string;
  /** 条件名称（条件型奖励） */
  name?: string;
  /** amount = 固定金额；rate = 按业绩比例；open = 金额不固定（补足、公式等） */
  kind: 'amount' | 'rate' | 'open';
  value: number;
  min: number | null;
  max: number | null;
}
export interface RuleSpec {
  reward: string;
  mode: 'tier' | 'conditional' | 'unit' | 'open';
  tiers: RuleTier[];
  /** 逐单计奖：一人可有多张保单分别计奖 */
  perPolicy: boolean;
  /** 档位带业绩区间（分档依据为金额类统计指标） */
  ranged: boolean;
  sig: string;
}
export interface RosterItem {
  tier: number;
  amount: number;
  measure: number;
  /** measure 是否为业绩金额（元）；否则为件数、次数或达标数量 */
  money: boolean;
  policies?: { tier: number; measure: number; amount: number }[];
}

type AnyRow = { label?: string; ranges?: { min: number | null; max: number | null }[]; output?: { type?: string; value?: { kind?: string; value?: number | null }; target?: { kind?: string; value?: number | null } } };
const single = (v?: { kind?: string; value?: number | null }) => (v?.kind === 'single' && typeof v.value === 'number' ? v.value : null);
const UNIFIED = '统一标准';

export function ruleSpec(s: Pick<Scheme, 'rewards'>): RuleSpec {
  const reward = s.rewards[0];
  const open = (mode: RuleSpec['mode'] = 'open'): RuleSpec => ({ reward: reward?.name ?? '', mode, tiers: [{ label: UNIFIED, kind: 'open', value: 0, min: null, max: null }], perPolicy: false, ranged: false, sig: `${mode}:1` });
  if (!reward) return open();
  const st = reward.standard as unknown as { mode?: string; keys?: { kind?: string }[]; rows?: AnyRow[]; output?: AnyRow['output'] };
  const perPolicy = (reward as { calculationGrain?: string }).calculationGrain === 'policy' || /逐单/.test(reward.name);
  const tierOf = (row: AnyRow, i: number, n: number): RuleTier => {
    const out = row.output; const v = single(out?.value);
    const range = row.ranges?.[0];
    const base = { label: n > 1 ? `第 ${i + 1} 档` : UNIFIED, name: row.label, min: range?.min ?? null, max: range?.max ?? null };
    if (out?.type === 'amount' && v != null && v > 0) return { ...base, kind: 'amount', value: v };
    if (out?.type === 'rate' && v != null && v > 0) return { ...base, kind: 'rate', value: v };
    return { ...base, kind: 'open', value: single(out?.target) ?? 0 };
  };
  let spec: RuleSpec;
  if ((st.mode === 'tier' || st.mode === 'conditional') && st.rows?.length) {
    const tiers = st.rows.map((row, i) => tierOf(row, i, st.rows!.length));
    const ranged = st.mode === 'tier' && st.keys?.[0]?.kind === 'measure' && tiers.every((t) => t.min != null || t.max != null);
    spec = { reward: reward.name, mode: st.mode, tiers: ranged ? tiers : tiers.map((t) => ({ ...t, min: null, max: null })), perPolicy, ranged, sig: '' };
  } else if (st.mode === 'fixed' && st.output) {
    const v = single(st.output.value);
    if (st.output.type === 'unitPrice' && v != null && v > 0) spec = { reward: reward.name, mode: 'unit', tiers: [{ label: UNIFIED, kind: 'amount', value: v, min: null, max: null }], perPolicy: false, ranged: false, sig: '' };
    else if (st.output.type === 'amount' && v != null && v > 0) spec = { reward: reward.name, mode: 'conditional', tiers: [{ label: UNIFIED, kind: 'amount', value: v, min: null, max: null }], perPolicy, ranged: false, sig: '' };
    else return open();
  } else return open();
  spec.sig = `${spec.mode}:${spec.perPolicy ? 'p' : ''}:${spec.tiers.map((t) => `${t.kind}${t.value}/${t.min ?? ''}-${t.max ?? ''}`).join(',')}`;
  return spec;
}

/** 档位名称（规则顺序）。兑现清单、监控、评价的档位只取这里的名称 */
export const tierNames = (s: Pick<Scheme, 'rewards'>) => ruleSpec(s).tiers.map((t) => t.label);

/** 奖励结构：计奖对象 + 各奖励项的标准类型与奖励形式。同类基准只在同一子类且同一奖励结构的方案之间比较 */
export function rewardShape(s: Pick<Scheme, 'rewards' | 'participants'>): string {
  const one = (r: Scheme['rewards'][number]) => {
    const st = r.standard as unknown as { mode?: string; rows?: AnyRow[]; output?: AnyRow['output'] };
    const outs = [...new Set((st.rows?.length ? st.rows.map((x) => x.output?.type) : [st.output?.type]).filter(Boolean))].sort();
    return `${st.mode ?? 'none'}(${outs.join('/')})`;
  };
  return `${s.participants?.objectType ?? 'person'}|${s.rewards.map(one).sort().join('+')}`;
}

/* ---------- 名单生成 ---------- */
const cents = (v: number) => Math.round(v * 100);
const allAmount = (spec: RuleSpec) => spec.mode !== 'unit' && spec.tiers.every((t) => t.kind === 'amount');
const hasRate = (spec: RuleSpec) => spec.tiers.some((t) => t.kind === 'rate') && spec.tiers.every((t) => t.kind !== 'open');
/** 档位的典型业绩值与典型奖励金额 */
const typMeasure = (t: RuleTier) => { const lo = t.min && t.min > 0 ? t.min : 100000; return t.max != null ? Math.min(lo * 1.5, (lo + t.max) / 2) : lo * 1.5; };
const typAmount = (t: RuleTier) => (t.kind === 'rate' ? typMeasure(t) * t.value : Math.max(1, t.value));

/** 各档人数占比：p ∝ 典型金额^(-γ)；γ 由二分求出，使人数接近预计人数 */
function shares(typ: number[], total: number, want: number): number[] {
  // 单笔金额超过合计一成的高档位不安排人员（小规模方案不出现个别大额占去大半预算）
  const usable = typ.map((a) => a <= total * 0.1 || a === Math.min(...typ));
  const at = (g: number) => { const p = typ.map((a, i) => (usable[i] ? Math.pow(a, -g) : 0)); const sum = p.reduce((a, b) => a + b, 0); return p.map((x) => x / sum); };
  const count = (g: number) => total / at(g).reduce((a, p, i) => a + p * typ[i], 0);
  let lo = -3, hi = 3;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (count(mid) < want) lo = mid; else hi = mid; }
  const p = at((lo + hi) / 2); const sum = p.reduce((a, x, i) => a + x * typ[i], 0);
  return p.map((x, i) => (x * typ[i]) / sum);
}

/** 全部为固定金额档位时各档的数量：合计尽量等于 total，rest 为无法由档位金额组合出的尾差（分） */
function fixedCounts(spec: RuleSpec, total: number, want: number): { counts: number[]; rest: number } {
  const xs = spec.tiers.map((t) => cents(t.value));
  const T = cents(total);
  const b = xs.indexOf(Math.min(...xs));
  const sh = shares(spec.tiers.map((t) => t.value), total, want);
  const counts = xs.map((x, k) => (k === b ? 0 : Math.floor((T * sh[k]) / x)));
  const used = () => counts.reduce((a, n, k) => a + n * xs[k], 0);
  const close = () => { counts[b] = 0; const left = T - used(); counts[b] = left > 0 ? Math.floor(left / xs[b]) : 0; return T - used(); };
  let rest = close();
  if (rest !== 0) {
    // 微调其余档位数量，找到能整除的组合
    search: for (let d = 1; d <= 12; d++) for (const sign of [-1, 1]) for (let k = 0; k < xs.length; k++) {
      if (k === b || counts[k] + sign * d < 0) continue;
      counts[k] += sign * d;
      const left = T - counts.reduce((a, n, j) => a + (j === b ? 0 : n * xs[j]), 0);
      if (left >= 0 && left % xs[b] === 0) { rest = close(); break search; }
      counts[k] -= sign * d;
    }
    rest = close();
  }
  return { counts, rest };
}

/** 按规则可以精确复算的应兑合计：全部为固定金额档位（或单价 × 数量）时，把金额就近取到档位金额能组合出的数 */
export function snapTotal(spec: RuleSpec, total: number, hint: (total: number) => number): number {
  if (!(total > 0)) return total;
  if (spec.mode === 'unit') { const x = cents(spec.tiers[0].value); return (Math.round(cents(total) / x) * x) / 100; }
  if (!allAmount(spec)) return total;
  const xs = spec.tiers.map((t) => cents(t.value)); const min = Math.min(...xs);
  if (xs.every((x) => x % min === 0)) return Math.max(min, Math.round(cents(total) / min) * min) / 100;
  let v = total;
  for (let i = 0; i < 4; i++) { const { rest } = fixedCounts(spec, v, hint(v) * (spec.perPolicy ? 4 : 1)); if (!rest) return v; v = (cents(v) - rest) / 100; }
  return v;
}

const within = (t: RuleTier, r: () => number, spread = 1.2) => {
  const lo = t.min && t.min > 0 ? t.min : 10000;
  const hi = t.max != null ? Math.min(t.max - 100, lo * (1 + spread)) : lo * (1 + spread);
  return Math.max(lo, Math.round((lo + (hi - lo) * r() * r()) / 100) * 100);
};

/**
 * 按档位结构生成一期兑现名单（全量，按金额从高到低）。
 * 每人金额 = 所在档位的固定金额（逐单计奖为各保单档位金额之和），或 业绩 × 档位比例；业绩落在档位区间内，档位随业绩单调。
 * 合计等于 total；档位金额无法组合出 total 的尾差并入金额最高的一行。
 */
export function buildRoster(spec: RuleSpec, total: number, hint: number, r: () => number): RosterItem[] {
  if (!(total > 0)) return [];
  const want = Math.max(1, hint);
  let items: RosterItem[] = [];
  let rest = 0;
  if (spec.mode === 'unit') {
    const x = cents(spec.tiers[0].value); const units = Math.floor(cents(total) / x);
    rest = cents(total) - units * x;
    const n = Math.max(1, Math.min(want * 3, units));
    const w = Array.from({ length: n }, () => 0.5 + r());
    const sum = w.reduce((a, b) => a + b, 0); let left = units - n;
    const extra = w.map((v) => Math.floor(((units - n) * v) / sum)); left -= extra.reduce((a, b) => a + b, 0);
    for (let i = 0; left > 0; i = (i + 1) % n, left--) extra[i] += 1;
    items = extra.map((e) => ({ tier: 0, measure: units >= n ? 1 + e : 0, amount: ((units >= n ? 1 + e : 0) * x) / 100, money: false }));
  } else if (allAmount(spec)) {
    const fc = fixedCounts(spec, total, want * (spec.perPolicy ? 4 : 1)); rest = fc.rest;
    const unit = (k: number) => ({ tier: k, amount: spec.tiers[k].value, measure: spec.ranged ? within(spec.tiers[k], r) : 1 });
    if (!spec.perPolicy) items = fc.counts.flatMap((n, k) => Array.from({ length: n }, () => ({ ...unit(k), money: spec.ranged })));
    else {
      // 逐单计奖：高档保单各归一人，其余保单按 1—3 张归到人
      const b = fc.counts.indexOf(Math.max(...fc.counts));
      let low = fc.counts[b];
      const take = () => { const u = r(); const n = Math.min(low, u < 0.55 ? 1 : u < 0.85 ? 2 : 3); low -= n; return Array.from({ length: n }, () => unit(b)); };
      const people: ReturnType<typeof unit>[][] = [];
      fc.counts.forEach((n, k) => { if (k !== b) for (let i = 0; i < n; i++) people.push([unit(k), ...(r() < 0.5 ? take() : [])]); });
      while (low > 0) people.push(take());
      items = people.filter((p) => p.length).map((ps) => ({ tier: Math.max(...ps.map((p) => p.tier)), amount: ps.reduce((a, p) => a + cents(p.amount), 0) / 100, measure: ps.reduce((a, p) => a + p.measure, 0), money: spec.ranged, policies: ps.sort((x, y) => y.amount - x.amount) }));
    }
  } else if (hasRate(spec)) {
    const sh = shares(spec.tiers.map(typAmount), total, want);
    const c = spec.tiers.findIndex((t) => t.kind === 'rate');
    let used = 0;
    spec.tiers.forEach((t, k) => {
      if (k === c) return;
      const n = t.kind === 'amount' ? Math.floor((total * sh[k]) / t.value) : Math.round((total * sh[k]) / typAmount(t));
      for (let i = 0; i < n; i++) {
        const measure = within(t, r, t.kind === 'rate' ? 0.9 : 1);
        const amount = t.kind === 'amount' ? t.value : Math.round(measure * t.value * 100) / 100;
        if (cents(used + amount) > cents(total)) break;
        items.push({ tier: k, measure, amount, money: true }); used = cents(used + amount) / 100;
      }
    });
    // 收口档：最低的比例档，按业绩 × 比例把余额分到人
    const t = spec.tiers[c]; const B = cents(total) - cents(used);
    const lo = cents((t.min && t.min > 0 ? t.min : 10000) * t.value);
    // 上一档起点以内取数，档位随业绩单调
    const loM = t.min && t.min > 0 ? t.min : 10000;
    const capM = spec.tiers.map((x) => x.min ?? 0).filter((m) => m > loM).sort((a, b) => a - b)[0] ?? t.max ?? null;
    let n = Math.max(1, Math.round(B / cents(capM ? (loM + 0.42 * (capM - loM)) * t.value : typAmount(t))));
    n = Math.min(n, Math.floor(B / lo));
    if (n < 1) { if (B > 0) rest = B; } else {
      const step = Math.max(1, Math.round(100 * t.value * 100));
      const w = Array.from({ length: n }, () => (capM ? 0.55 + r() * 0.9 : 0.15 + r() * r() * 1.6)); const sum = w.reduce((a, b) => a + b, 0);
      const free = B - n * lo; const units = Math.floor(free / step);
      const parts = w.map((v) => Math.floor((units * v) / sum));
      let left = units - parts.reduce((a, b) => a + b, 0);
      for (let i = 0; left > 0; i = (i + 1) % n, left--) parts[i] += 1;
      rest = free - units * step;
      // 不足一个步长的余额：能按 1 元业绩折算时并入第一人，仍可按比例复算
      const fine = Math.max(1, Math.round(t.value * 100));
      if (rest && rest % fine === 0) { parts[0] += rest / step; rest = 0; }
      parts.forEach((p) => { const amount = Math.round(lo + p * step) / 100; items.push({ tier: c, amount, measure: Math.round(amount / t.value), money: true }); });
    }
  } else {
    // 金额不固定的奖励：按人分配，档位按金额名次自高到低
    const n = Math.max(1, want);
    const w = Array.from({ length: n }, (_, i) => (3.2 - (2.6 * i) / n) * (0.9 + r() * 0.2)); const sum = w.reduce((a, b) => a + b, 0);
    const T = cents(total); const unit = T >= n * 10000 && T % 10000 === 0 ? 10000 : 1;
    const parts = w.map((v) => Math.floor((T / unit) * (v / sum)) * unit);
    parts[0] += T - parts.reduce((a, b) => a + b, 0);
    const K = spec.tiers.length;
    items = parts.map((p, i) => ({ tier: Math.max(0, K - 1 - Math.floor((i * K) / n)), amount: p / 100, measure: 0, money: false }));
  }
  if (!items.length) items = [{ tier: 0, amount: 0, measure: 0, money: false }];
  items.sort((a, b) => b.amount - a.amount || b.tier - a.tier || b.measure - a.measure);
  if (rest) items[0].amount = (cents(items[0].amount) + rest) / 100;
  return items;
}

/** 保单号（由工号与序号确定） */
export function policyNoOf(agentCode: string, j: number, year: string): string {
  const n = (Number(agentCode.replace(/\D/g, '')) * 7 + j) * 48271 % 9999991;
  return `886001${year.slice(2, 4)}${String(n).padStart(7, '0')}${n % 10}`;
}
