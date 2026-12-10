/**
 * 目标达成率、达标次数、档内递增的四个子方案草稿（均可编辑、试算）：
 *  A 浙江分公司 2026 年二季度健康险产品专项获费方案（中支机构 · 分机构目标 · 按目标达成率分档）
 *  B 收展渠道 2027 年 1 月首月大单专项费用支持方案（分公司 · 达成率直接作系数 · 超额达成部分计提）
 *  C 湖北分公司 2026 年 1 月竞赛保费奖（营销员 · 档内每满 20 万加 1.5 万）
 *  D 分公司营销渠道持续万 C 奖励方案（营销员 · 逐月 · 按达标统计类指标“持续万C连续达标月数”分档，起算月份 2024 年 1 月）
 * 新装载与已保存的数据都会补入（store/boot.ts loadHistoricalReviews）。
 */
import type { Condition, ConditionGroup, CustomIndicator, FieldRef, Measure, Output, RewardItem, Scheme, Standard, TierRow } from '@/types/scheme';
import { blankScheme } from '@/utils/blank';
import { attachScheme, createMaster, type World } from '@/utils/engine';
import { ensureScopes, setPolicy } from '@/utils/fixedRules';
import { commonDef, defKey, referIndicator } from '@/utils/indicatorLib';
import { withCount } from '@/utils/achieveCount';
import { rng } from '@/utils/lc';
import { commonById, defaultBudgetSubject, flatOrgs } from './library';
import { USERS } from './users';

export const RATE_STEP_IDS = { A: 'S-ZJ-2604-HEALTH', B: 'S-HQ-2701-BIGCASE', C: 'S-HB-2601-RACE', D: 'S-HB-2507-WANC' } as const;
const MASTERS = { A: 'M-ZJ-2604-HEALTH', B: 'M-HQ-2701-SZ', C: 'M-HB-2601-RACE', D: 'M-HB-2507-WANC' } as const;

const W = 10000;
const money = (value: number) => ({ kind: 'single' as const, value });
const amount = (n: number): Output => ({ type: 'amount', value: money(n) });
const rate = (base: FieldRef, pct: number): Output => ({ type: 'rate', base, value: money(pct / 100) });
const M = (measureId: string): FieldRef => ({ kind: 'measure', measureId });
const T = (targetId: string, part: 'rate' | 'excess'): FieldRef => ({ kind: 'target', targetId, part });
const C = (id: string, field: FieldRef, op: Condition['op'], value?: unknown): Condition => ({ id, field, op, value });
const G = (id: string, items: ConditionGroup['items']): ConditionGroup => ({ id, logic: 'and', items });
const row = (id: string, min: number | null, max: number | null, output: Output, extra: Partial<TierRow> = {}): TierRow =>
  ({ id, ranges: [{ min, max, bounds: '[)' }], output, ...extra });
const tier = (key: FieldRef, rows: TierRow[]): Standard => ({ mode: 'tier', keys: [key], method: 'highest', rows });

/** 取自指标库常用指标，slices 为在预设上调整的维度取值 */
function common(id: string, commonId: string, slices: Record<string, string> = {}, extra: Partial<Measure> = {}): Measure {
  const def = commonDef(commonById(commonId)!, '个险');
  return { id, ...def, source: { ...def.source, slices: { ...def.source.slices, ...slices } }, scopeId: 'self', basis: 'inherit', ...extra };
}
function reward(id: string, name: string, standard: Standard, extra: Partial<RewardItem> = {}): RewardItem {
  return { id, name, standard, period: { mode: 'scheme' }, controls: [], eligibility: [], flags: { basicLawBenefit: false, promotionAssessment: false, achievementRate: false, costBase: false }, ...extra };
}
function settle(s: Scheme, org: boolean) {
  Object.assign(s.settlement, {
    method: 'auto', channels: org ? ['预算划拨'] : ['佣金加款'], tax: org ? '不涉及' : '合并佣金计税', taxConfirmed: true,
    crossSchemePolicy: 'allBoth', schemeCap: { enabled: true, base: 'budget', overflow: 'warn' },
    clawbacks: org ? [] : [{ id: 'leave', trigger: '离职/解约', action: '未兑现部分不予兑现', preset: true }],
    evidence: org ? ['机构费用使用明细'] : [],
  });
}
function basic(s: Scheme, name: string, sub: string, start: string, end: string, budget: number) {
  Object.assign(s.basic, { name, category: 'BD', subCategory: sub, periodStart: start, periodEnd: end, budgetSubject: defaultBudgetSubject[sub], budgetSubjectFollowsCategory: true, budgetAmount: budget });
}

/* ---------- A 浙江 二季度健康险专项获费（中支） ---------- */
export const ZJ_HEALTH_TARGETS: [string, number][] = [
  ['ZJ-HZ', 1245], ['ZJ-WZ', 713], ['ZJ-HUZ', 564], ['ZJ-JH', 524], ['ZJ-JX', 509], ['ZJ-TZ', 433], ['ZJ-LS', 348], ['ZJ-SX', 272], ['ZJ-QZ', 140],
];
function schemeA(now: string): Scheme {
  const user = USERS.find((u) => u.id === 'u-zj-person-review')!;
  const s = blankScheme(RATE_STEP_IDS.A, user, 'ZJ', '个险');
  basic(s, '浙江分公司2026年二季度健康险产品专项获费方案', 'BD-01', '2026-04-01', '2026-06-30', 4000000);
  Object.assign(s.participants, { objectType: 'org', orgLevel: '中支', orgScope: ['ZJ'] });
  s.measures.push(
    // 达成率口径：健康险首年期交保费，含组合销售的一年期健康类产品
    common('HEALTH', 'A-01', { 险种类型: '健康险' }),
    // 计提口径：十年期及以上健康险首年期交保费（一年期健康险计入达成率但不计提费用）
    common('HEALTH10', 'A-01', { 险种类型: '健康险', 保障期限: '十年期及以上' }),
  );
  s.basic.targets.push({
    id: 'health', label: '健康险首年期交保费', measureId: 'HEALTH', unit: '元', basisNote: '分公司二季度健康险计划，含组合销售的一年期健康类产品',
    value: { kind: 'byOrg', defaultValue: null, rows: ZJ_HEALTH_TARGETS.map(([orgId, v]) => ({ orgId, value: v * W })) },
  });
  const ten = M('HEALTH10');
  s.rewards = [
    reward('incentive', '专项激励', tier(T('health', 'rate'), [
      row('lt80', null, 80, { type: 'none' }),
      row('80', 80, 100, rate(ten, 4)),
      row('100', 100, null, rate(ten, 6)),
    ])),
    reward('support', '专项支持', { mode: 'fixed', output: rate(ten, 4) }),
  ];
  s.settlement.relations = [{ a: 'incentive', b: 'support', relation: 'both' }];
  s.basic.note = '获费点数 = 专项激励点数 + 专项支持点数 4%；计提基数为十年期及以上健康险首年期交保费，一年期健康险计入达成率但不计提费用。';
  s.basic.undertake = '01';
  settle(s, true);
  s.settlement.redistribution = '由中支按本方案费用使用规定统筹使用。';
  setPolicy(s, { basis: '承保日', excludeCooling: true });
  s.updatedAt = now;
  return s;
}

/* ---------- B 收展渠道 首月大单专项费用支持（分公司） ---------- */
/** 各分公司 1 月首年期交月度计划（元，按 10 万取整，确定性生成） */
export function januaryPlans(): [string, number][] {
  const r = rng('rate-step-B-plan');
  return flatOrgs.filter((o) => o.level === '分公司').map((o) => [o.id, Math.round((800 + r() * 5200) / 10) * 10 * W]);
}
function schemeB(now: string): Scheme {
  const user = USERS.find((u) => u.id === 'u-hq-review')!;
  const s = blankScheme(RATE_STEP_IDS.B, user, 'HQ', '收展');
  basic(s, '收展渠道2027年1月首月大单专项费用支持方案', 'BD-03', '2027-01-01', '2027-01-31', 9000000);
  Object.assign(s.participants, { objectType: 'org', orgLevel: '分公司', orgScope: ['HQ'] });
  s.measures.push(
    common('PLAN', 'A-01'),
    common('POLICY', 'A-03'),
  );
  s.basic.targets.push({
    id: 'jan', label: '1月首年期交月度计划', measureId: 'PLAN', unit: '元', basisNote: '各分公司收展渠道年度计划分解的1月月度计划',
    value: { kind: 'byOrg', defaultValue: null, rows: januaryPlans().map(([orgId, value]) => ({ orgId, value })) },
  });
  const years = (op: Condition['op'], v: number) => C('years-' + op + v, { kind: 'dimension', dimensionId: 'D04-05' }, op, v);
  s.rewards = [
    reward('bigcase', '首月大单专项费用支持', {
      mode: 'conditional', pick: 'highest', rows: [
        { id: 'y3', label: '三年期单件主险期交保费5万元及以上', condition: G('y3', [years('eq', 3), C('p3', M('POLICY'), 'gte', 50000)]), output: rate(M('POLICY'), 3) },
        { id: 'y5', label: '五年期及以上单件主险期交保费2万元及以上', condition: G('y5', [years('gte', 5), C('p5', M('POLICY'), 'gte', 20000)]), output: rate(M('POLICY'), 3) },
      ],
    }, {
      calculationGrain: 'policy', period: { mode: 'fixed', start: '2027-01-01', end: '2027-01-23' },
      controls: [{ id: 'jan-coef', type: 'coefficient', label: '1月首年期交月度计划达成率系数', keyRef: T('jan', 'rate'), table: [
        { range: { min: 100, max: null, bounds: '[)' }, factor: 1 },
        { range: { min: 70, max: 100, bounds: '[)' }, factor: 1, useActualRate: true },
        { range: { min: null, max: 70, bounds: '[)' }, factor: 0 },
      ] }],
    }),
    reward('excess', '超额达成部分费用支持', tier(T('jan', 'rate'), [
      row('a100', 100, 110, rate(T('jan', 'excess'), 6), { ranges: [{ min: 100, max: 110, bounds: '()' }] }),
      row('a110', 110, 120, rate(T('jan', 'excess'), 7)),
      row('a120', 120, 130, rate(T('jan', 'excess'), 8)),
      row('a130', 130, 140, rate(T('jan', 'excess'), 9)),
      row('a140', 140, null, rate(T('jan', 'excess'), 10)),
    ])),
  ];
  s.settlement.relations = [{ a: 'bigcase', b: 'excess', relation: 'both' }];
  s.basic.note = '首月大单专项费用支持 = Σ（单件保单主险期交保费 × 单件支持比例）× 1月首年期交月度计划达成率系数；超额达成部分 = 1月首年期交保费实际达成超过月度计划的部分。';
  s.pending.push({ id: 'three-year', path: 'basic.note', kind: 'definition', text: '三年期单件支持比例仅适用于1月1日至3日承保的保单，3P8产品按对应支持比例的50%获取，请按正式发文核对产品清单。' });
  settle(s, true);
  s.settlement.redistribution = '由分公司统筹用于收展渠道业务推动。';
  setPolicy(s, { basis: '承保日', excludeCooling: true });
  s.updatedAt = now;
  return s;
}

/* ---------- C 湖北 1 月竞赛保费奖（营销员，档内递增） ---------- */
export const HB_RACE_TIERS: [number, number, number][] = [
  // 下限（万元）、奖励（万元）、其中总公司承担（万元）
  [61.8, 4.5, 1], [81.8, 6, 1], [100, 10, 1], [200, 20, 2], [300, 30, 3], [500, 50, 5], [1000, 100, 10],
];
function schemeC(now: string): Scheme {
  const user = USERS.find((u) => u.id === 'u-hb-1')!;
  const s = blankScheme(RATE_STEP_IDS.C, user, 'HB', '个险');
  basic(s, '湖北分公司2026年1月竞赛保费奖', 'BD-03', '2026-01-01', '2026-01-31', 3000000);
  s.measures.push(common('PREM', 'A-01'));
  s.basic.qualitativeTarget = { objective: '推动高产能营销员1月首年期交保费冲刺', evidence: '按竞赛期间首年期交保费核对' };
  s.rewards = [reward('race', '竞赛保费奖', tier(M('PREM'), HB_RACE_TIERS.map(([min, award, hq], i) => row('t' + i, min * W, HB_RACE_TIERS[i + 1]?.[0] != null ? HB_RACE_TIERS[i + 1][0] * W : null, amount(award * W), {
    fundingSplit: [{ source: '总公司', part: amount(hq * W) }],
    ...(min >= 100 ? { stepUp: { size: 20 * W, add: 1.5 * W } } : {}),
  }))))];
  s.basic.note = '100万元档起，各档档内每满20万元加1.5万元，达到下一档时按下一档计算；各档中总公司承担部分见出资拆分。';
  settle(s, false);
  setPolicy(s, { basis: '承保日', excludeCooling: true });
  s.updatedAt = now;
  return s;
}

/* ---------- D 持续万C（营销员，逐月，连续达标月数） ---------- */
export const WANC_INDICATOR_NAME = '持续万C连续达标月数';
/** 方案内建的达标统计指标“持续万C连续达标月数”（基于 FYC，≥10,000元，按月、连续达标）；已有同名同口径的直接沿用 */
export function wancIndicator(world: World, now: string): CustomIndicator {
  const user = USERS.find((u) => u.id === 'u-hb-1')!;
  const cm = commonById('C-01')!;
  const def = withCount(commonDef(cm, '个险'), { base: { kind: 'common', id: cm.id, name: cm.name, unit: cm.unit }, op: '≥', value: 10000, kind: 'periods', unit: 'month', streak: 'consecutive' });
  const hit = world.lc.indicators.find((x) => x.owner === user.id && x.name === WANC_INDICATOR_NAME && defKey(x.def) === defKey(def));
  if (hit) return hit;
  const seq = ++world.lc.seq;
  const ci: CustomIndicator = { id: `CI${seq}`, code: `GR-HB-${String(seq).slice(-4)}`, name: WANC_INDICATOR_NAME, desc: '持续万C：当月FYC达到1万元为当月达标，按月统计连续达标的月数。',
    level: 'mine', channel: '个险', orgId: 'HB', owner: user.id, status: 'active', version: 1, def, history: [], createdAt: now, updatedAt: now, updatedBy: user.name };
  world.lc.indicators.unshift(ci);
  return ci;
}

function schemeD(now: string, world: World): Scheme {
  const user = USERS.find((u) => u.id === 'u-hb-1')!;
  const s = blankScheme(RATE_STEP_IDS.D, user, 'HB', '个险');
  basic(s, '分公司营销渠道持续万C奖励方案', 'BD-02', '2025-07-01', '2025-12-31', 1200000);
  const fyc = common('FYC', 'C-01');
  s.measures.push(fyc);
  // 达标次数为指标（单位：次）；起算月份 2024-01 在引用处设置
  const timesId = referIndicator(s, wancIndicator(world, now), world.lc.indicators);
  const times = s.measures.find((m) => m.id === timesId)!;
  times.id = 'FYC_TIMES';
  times.countFrom = '2024-01';
  s.basic.qualitativeTarget = { objective: '稳定万C人力，提升持续绩优占比', evidence: '按月核对FYC达到1万元的营销员人数' };
  const wan = () => C('wan', M('FYC'), 'gte', 10000);
  s.rewards = [reward('wanc', '持续万C奖励', tier(M('FYC_TIMES'), [
    row('n2', 2, 3, amount(1000)),
    row('n3', 3, 12, amount(1500)),
    row('n12', 12, null, amount(2000)),
  ]), {
    eligibility: [G('month', [wan()])],
    periodic: { periods: { mode: 'calendar', unit: 'month' }, achievement: G('achieve', [wan()]) },
  })];
  s.basic.note = '逐月计算：当月FYC达到1万元为前提，按截至当月的FYC 1万元连续达标月数分档，连续月数自2024年1月起算。';
  settle(s, false);
  setPolicy(s, { basis: '承保日', excludeCooling: true });
  s.updatedAt = now;
  return s;
}

/** 补入四个草稿及其主方案；已存在的不重复添加 */
export function addRateStepExamples(world: World, now: string) {
  const defs = [
    { key: 'A', build: schemeA, master: { name: '浙江分公司2026年二季度健康险专项推动方案', orgId: 'ZJ', channel: '个险', uid: 'u-zj-person-review', start: '2026-04-01', end: '2026-06-30', goal: '推动健康险首年期交保费达成二季度计划。' } },
    { key: 'B', build: schemeB, master: { name: '收展渠道2027年一季度业务支持政策', orgId: 'HQ', channel: '收展', uid: 'u-hq-review', start: '2027-01-01', end: '2027-03-31', goal: '确保一季度首年期交保费达成年度计划的45%。' } },
    { key: 'C', build: schemeC, master: { name: '湖北分公司2026年1月竞赛方案', orgId: 'HB', channel: '个险', uid: 'u-hb-1', start: '2026-01-01', end: '2026-01-31', goal: '推动高产能营销员首年期交保费冲刺。' } },
    { key: 'D', build: schemeD, master: { name: '分公司营销渠道2025年下半年绩优持续方案', orgId: 'HB', channel: '个险', uid: 'u-hb-1', start: '2025-07-01', end: '2025-12-31', goal: '稳定万C人力，提升持续绩优占比。' } },
  ] as const;
  for (const { key, build, master } of defs) {
    const sid = RATE_STEP_IDS[key];
    if (world.schemes.some((s) => s.id === sid)) continue;
    const user = USERS.find((u) => u.id === master.uid)!;
    const ctx = { w: world, user, now };
    const mid = MASTERS[key];
    if (!world.lc.masters.some((m) => m.id === mid)) {
      createMaster(ctx, { id: mid, name: master.name, orgId: master.orgId, channel: master.channel, periodStart: master.start, periodEnd: master.end, goal: master.goal, targets: [] });
    }
    const s = key === 'D' ? schemeD(now, world) : (build as (now: string) => Scheme)(now);
    ensureScopes(s);
    world.schemes.push(s);
    attachScheme(ctx, s.id, mid);
  }
}

/**
 * 已保存数据的升级：持续万C样例原以统计方式“达标次数”配置，改为引用达标统计类指标。
 * 仅当该样例仍为草稿、且仍是旧写法时按新配置重建；不改动其他方案与数据。返回是否已替换。
 */
export function upgradeWancExample(world: World, now: string): boolean {
  const i = world.schemes.findIndex((s) => s.id === RATE_STEP_IDS.D);
  const old = world.schemes[i];
  if (!old || old.status !== 'draft' || !old.measures.some((m) => m.id === 'FYC_TIMES' && m.statMode?.kind === 'achieveCount')) return false;
  const next = schemeD(now, world);
  ensureScopes(next);
  world.schemes[i] = next;
  return true;
}
