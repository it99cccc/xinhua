/**
 * 统计范围与统计方式专项（规范 V1.1）的两个子方案草稿：
 *  E 湖北分公司 2026 年 6 月鑫人力方案（营销员）
 *    发文“方案奖励 = 达鑫奖励 ×（1 + 平移系数 + 主管垂范系数 + 三优组系数）”拆为四个奖励项，后三项以达鑫奖励结果为比例基数；
 *    主管垂范取“所在营业组 · 主管本人”，三优组取“所在营业组”的达鑫人数，且所在营业组不为无主管的营业组。
 *  F 营销渠道 2026 年二季度月均鑫人力达成奖励方案（分公司）：鑫人力取二季度月均，按分机构目标达成率分档。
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

export const XIN_IDS = { E: 'S-HB-2606-XIN', F: 'S-HQ-2604-XINAVG' } as const;
const MASTERS = { E: 'M-HB-2606-XIN', F: 'M-HQ-2604-XINAVG' } as const;

const money = (value: number) => ({ kind: 'single' as const, value });
const amount = (n: number): Output => ({ type: 'amount', value: money(n) });
const rate = (base: FieldRef, pct: number): Output => ({ type: 'rate', base, value: money(pct / 100) });
const M = (measureId: string): FieldRef => ({ kind: 'measure', measureId });
const R = (rewardId: string): FieldRef => ({ kind: 'reward', rewardId });
const D = (dimensionId: string): FieldRef => ({ kind: 'dimension', dimensionId });
const C = (id: string, field: FieldRef, op: Condition['op'], value?: unknown): Condition => ({ id, field, op, value });
const G = (id: string, items: ConditionGroup['items'], logic: ConditionGroup['logic'] = 'and', label?: string): ConditionGroup => ({ id, logic, items, ...(label ? { label } : {}) });
const row = (id: string, min: number | null, max: number | null, output: Output): TierRow => ({ id, ranges: [{ min, max, bounds: '[)' }], output });
const fixed = (start: string, end: string) => ({ mode: 'fixed' as const, start, end });

function common(id: string, commonId: string, extra: Partial<Measure> = {}): Measure {
  const def = commonDef(commonById(commonId)!, '个险');
  return { id, ...def, scopeId: 'self', basis: 'inherit', ...extra };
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

/** 方案内建的达标统计指标“鑫人力”（FYC ≥ 3,000 元的人数）；已有同名同口径的直接沿用 */
function xinIndicator(world: World, now: string, uid: string, orgId: string): CustomIndicator {
  const user = USERS.find((u) => u.id === uid)!;
  const cm = commonById('C-01')!;
  const def = withCount(commonDef(cm, '个险'), { base: { kind: 'common', id: cm.id, name: cm.name, unit: cm.unit }, op: '≥', value: 3000, kind: 'objects', objectUnit: '人' });
  const hit = world.lc.indicators.find((x) => x.owner === user.id && x.name === '鑫人力' && defKey(x.def) === defKey(def));
  if (hit) return hit;
  const seq = ++world.lc.seq;
  const ci: CustomIndicator = { id: `CI${seq}`, code: `GR-${orgId}-${String(seq).slice(-4)}`, name: '鑫人力', desc: '统计期间内首年佣金（FYC）达到3,000元的营销员人数。',
    level: 'mine', channel: '个险', orgId, owner: user.id, status: 'active', version: 1, def, history: [], createdAt: now, updatedAt: now, updatedBy: user.name };
  world.lc.indicators.unshift(ci);
  return ci;
}

/* ---------- E 湖北 6 月鑫人力（营销员，四个奖励项） ---------- */
function schemeE(now: string, world: World): Scheme {
  const user = USERS.find((u) => u.id === 'u-hb-1')!;
  const s = blankScheme(XIN_IDS.E, user, 'HB', '个险');
  Object.assign(s.basic, { name: '湖北分公司2026年6月鑫人力方案', category: 'BD', subCategory: 'BD-02', periodStart: '2026-06-01', periodEnd: '2026-06-30',
    budgetSubject: defaultBudgetSubject['BD-02'], budgetSubjectFollowsCategory: true, budgetAmount: 3600000 });
  s.participants.scopes.push(
    { id: 'ownTeam-leader', relation: 'ownTeam', level: '营业组', member: 'leader' },
    { id: 'ownTeam', relation: 'ownTeam', level: '营业组' },
  );
  s.measures.push(
    common('FYC', 'C-01'),
    common('FYC_MAY', 'C-01', { period: fixed('2026-05-01', '2026-05-31') }),
    common('FYC_22', 'C-01', { period: fixed('2026-06-01', '2026-06-22') }),
    common('FYC_LEAD8', 'C-01', { scopeId: 'ownTeam-leader', period: fixed('2026-06-01', '2026-06-08') }),
    common('FYC_LEAD15', 'C-01', { scopeId: 'ownTeam-leader', period: fixed('2026-06-01', '2026-06-15') }),
  );
  const xinId = referIndicator(s, xinIndicator(world, now, user.id, 'HB'), world.lc.indicators);
  const xin = s.measures.find((m) => m.id === xinId)!;
  xin.id = 'XIN_GROUP';
  xin.scopeId = 'ownTeam';
  const daxin = (id: string, m: string) => C(id, M(m), 'gte', 3000);
  s.basic.qualitativeTarget = { objective: '推动6月鑫人力增长，带动主管垂范与三优组建设', evidence: '按6月FYC核对达鑫人员、主管达鑫时点与所在营业组达鑫人数' };
  s.rewards = [
    reward('daxin', '达鑫奖励', { mode: 'fixed', output: amount(1200) }, { eligibility: [G('june', [daxin('june', 'FYC')], 'and', '6月达鑫')] }),
    reward('shift', '达鑫平移奖励', { mode: 'fixed', output: rate(R('daxin'), 20) }, { eligibility: [
      G('base', [daxin('may', 'FYC_MAY'), C('q2new', D('D05-03'), 'gte', '2026-04-01')], 'or', '5月达鑫或二季度入司'),
      G('by22', [daxin('by22', 'FYC_22')], 'and', '6月22日前达鑫'),
    ] }),
    reward('lead', '主管垂范奖励', { mode: 'conditional', pick: 'highest', rows: [
      { id: 'd8', label: '所在营业组主管6月8日前达鑫', condition: G('d8', [daxin('d8', 'FYC_LEAD8')]), output: rate(R('daxin'), 30) },
      { id: 'd15', label: '所在营业组主管6月15日前达鑫', condition: G('d15', [daxin('d15', 'FYC_LEAD15')]), output: rate(R('daxin'), 20) },
    ] }),
    reward('sanyou', '三优组奖励', { mode: 'fixed', output: rate(R('daxin'), 20) }, { eligibility: [
      G('sanyou', [C('xin3', M('XIN_GROUP'), 'gte', 3), C('headless', D('NEW-12'), 'isFalse')], 'and', '所在营业组达鑫人力不少于3人，且不为无主管的营业组'),
    ] }),
  ];
  s.settlement.relations = [
    { a: 'daxin', b: 'shift', relation: 'both' }, { a: 'daxin', b: 'lead', relation: 'both' }, { a: 'daxin', b: 'sanyou', relation: 'both' },
    { a: 'shift', b: 'lead', relation: 'both' }, { a: 'shift', b: 'sanyou', relation: 'both' }, { a: 'lead', b: 'sanyou', relation: 'both' },
  ];
  s.basic.note = '方案奖励 = 达鑫奖励 ×（1 + 平移系数 + 主管垂范系数 + 三优组系数），按四个奖励项分别计算后合计：达鑫奖励1,200元/人；达鑫平移、主管垂范、三优组分别按达鑫奖励的20%、30%或20%、20%计奖，未达鑫的人员三项均为0。主管垂范取所在营业组主管本人FYC，全组人员（含主管本人）享受。';
  s.pending.push({ id: 'xin-time', path: 'basic.note', kind: 'definition', text: '达鑫时点（6月8日、15日、22日）按承保日期认定，请按正式发文核对是否改按回单日期。' });
  settle(s, false);
  setPolicy(s, { basis: '承保日', excludeCooling: true });
  s.updatedAt = now;
  return s;
}

/* ---------- F 二季度月均鑫人力达成奖励（分公司，月均） ---------- */
export function xinAvgTargets(): [string, number][] {
  const r = rng('xin-avg-target');
  return flatOrgs.filter((o) => o.level === '分公司').map((o) => [o.id, Math.round((600 + r() * 2400) / 10) * 10]);
}
function schemeF(now: string, world: World): Scheme {
  const user = USERS.find((u) => u.id === 'u-hq-review')!;
  const s = blankScheme(XIN_IDS.F, user, 'HQ', '个险');
  Object.assign(s.basic, { name: '营销渠道2026年二季度月均鑫人力达成奖励方案', category: 'BD', subCategory: 'BD-01', periodStart: '2026-04-01', periodEnd: '2026-06-30',
    budgetSubject: defaultBudgetSubject['BD-01'], budgetSubjectFollowsCategory: true, budgetAmount: 6000000 });
  Object.assign(s.participants, { objectType: 'org', orgLevel: '分公司', orgScope: ['HQ'] });
  const xinId = referIndicator(s, xinIndicator(world, now, user.id, 'HQ'), world.lc.indicators);
  const xin = s.measures.find((m) => m.id === xinId)!;
  xin.id = 'XIN';
  xin.periodAgg = 'monthAvg';
  s.basic.targets.push({
    id: 'xin', label: '二季度月均鑫人力', measureId: 'XIN', unit: '人', basisNote: '各分公司二季度月均鑫人力计划',
    value: { kind: 'byOrg', defaultValue: null, rows: xinAvgTargets().map(([orgId, value]) => ({ orgId, value })) },
  });
  s.rewards = [reward('avg', '月均鑫人力达成奖励', { mode: 'tier', keys: [{ kind: 'target', targetId: 'xin', part: 'rate' }], method: 'highest', rows: [
    row('lt90', null, 90, { type: 'none' }),
    row('90', 90, 100, amount(150000)),
    row('100', 100, 110, amount(250000)),
    row('110', 110, null, amount(350000)),
  ] })];
  s.basic.note = '月均鑫人力 = 4月至6月各月鑫人力之和 ÷ 3；鑫人力为当月首年佣金（FYC）达到3,000元的营销员人数。按二季度月均鑫人力目标达成率分档。';
  s.basic.undertake = '01';
  settle(s, true);
  s.settlement.redistribution = '由分公司统筹用于营销渠道队伍建设。';
  setPolicy(s, { basis: '承保日', excludeCooling: true });
  s.updatedAt = now;
  return s;
}

/** 补入两个草稿及其主方案；已存在的不重复添加 */
export function addXinExamples(world: World, now: string) {
  const defs = [
    { key: 'E', build: schemeE, master: { name: '湖北分公司2026年6月队伍发展方案', orgId: 'HB', channel: '个险', uid: 'u-hb-1', start: '2026-06-01', end: '2026-06-30', goal: '推动6月鑫人力增长与三优组建设。' } },
    { key: 'F', build: schemeF, master: { name: '营销渠道2026年二季度队伍发展政策', orgId: 'HQ', channel: '个险', uid: 'u-hq-review', start: '2026-04-01', end: '2026-06-30', goal: '提升二季度月均鑫人力，夯实队伍规模。' } },
  ] as const;
  for (const { key, build, master } of defs) {
    const sid = XIN_IDS[key];
    if (world.schemes.some((s) => s.id === sid)) continue;
    const user = USERS.find((u) => u.id === master.uid)!;
    const ctx = { w: world, user, now };
    const mid = MASTERS[key];
    if (!world.lc.masters.some((m) => m.id === mid)) {
      createMaster(ctx, { id: mid, name: master.name, orgId: master.orgId, channel: master.channel, periodStart: master.start, periodEnd: master.end, goal: master.goal, targets: [] });
    }
    const s = build(now, world);
    ensureScopes(s);
    world.schemes.push(s);
    attachScheme(ctx, s.id, mid);
  }
}
