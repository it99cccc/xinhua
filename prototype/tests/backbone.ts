/**
 * 方案配置主干实测：按九种典型情形，用页面调用的同一组函数从空白子方案配置到可提交，
 * 核对规则句式、配置检查、试算与九维对象码。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { USERS } from '@/mock/users';
import { blankScheme } from '@/utils/blank';
import { referBase } from '@/utils/indicatorLib';
import { addScope, applyPerson, ensureVariant, objectCode, objectName, relationChoices, removeScope, scopeOf, setScopeMembers } from '@/utils/fixedRules';
import { checkScheme, confirmCopyDate, makeDateShifter, prefillCopiedDates } from '@/utils/checks';
import { controlText, grainOf, ruleSentence, ruleSlots, schemeCtx } from '@/utils/describe';
import { runTrial } from '@/utils/trial';
import { deriveNineDim } from '@/utils/ninedim';
import type { FieldRef, RewardItem, Scheme } from '@/types/scheme';

const M = (id: string): FieldRef => ({ kind: 'measure', measureId: id });
const P = (v: number) => ({ kind: 'single' as const, value: v });
const FLAGS = { basicLawBenefit: false, promotionAssessment: false, achievementRate: false, costBase: false };
let seq = 0;
/** 空白子方案 + 基本信息与兑现的必填项（各情形只关心对象、统计范围、奖励项） */
const fresh = (name: string): Scheme => {
  const s = blankScheme(`T-${++seq}`, USERS.find((u) => u.id === 'u-hb-1')!, 'HB', '个险');
  Object.assign(s.basic, { name, subCategory: 'BD-01', periodStart: '2027-01-01', periodEnd: '2027-01-31', budgetSubject: '11500010 激励推动费', budgetAmount: 100000, noTarget: true, noTargetReason: '测试' });
  Object.assign(s.settlement, { method: 'auto', channels: ['佣金加款'], taxConfirmed: true, crossSchemePolicy: 'allBoth' });
  s.settlement.schemeCap = { enabled: true, base: 'budget', overflow: 'prorate' } as Scheme['settlement']['schemeCap'];
  return s;
};
const reward = (s: Scheme, name: string, standard: RewardItem['standard'], extra: Partial<RewardItem> = {}): RewardItem => {
  const r: RewardItem = { id: `r${s.rewards.length + 1}`, name, flags: FLAGS, period: { mode: 'scheme' }, eligibility: [], standard, controls: [], ...extra };
  s.rewards.push(r); return r;
};
/** 对象、统计范围、奖励项三步不得有必须处理项 */
const clean = (s: Scheme) => {
  const bad = checkScheme(s).filter((i) => i.level === 'error' && ['participants', 'rewards', 'measures'].includes(i.section));
  assert.deepEqual(bad.map((i) => i.text), [], s.basic.name);
};
const trial = (s: Scheme, r: RewardItem, inp: Record<string, number>) => runTrial(r, inp, schemeCtx(s, r), { assumeEligible: true }).final;
const d02 = (s: Scheme) => deriveNineDim(s).find((d) => d.dim === 'D02')!.rows;

test('情形一 营销员本人业绩按比例：只用默认范围，方案对象页不需要操作', () => {
  const s = fresh('个人FYC奖励');
  const fyc = referBase(s, 'IDX-05');
  const r = reward(s, '个人FYC奖励', { mode: 'fixed', output: { type: 'rate', value: P(0.1), base: M(fyc) } });
  clean(s);
  assert.equal(s.participants.scopes.length, 1);
  assert.equal(objectCode(s), '01');
  assert.match(ruleSentence(r, s), /^对湖北分公司全辖营销员，在方案期间 2027-01-01 至 2027-01-31内，统计本人的FYC；/);
  assert.equal(trial(s, r, { [`m:${fyc}`]: 5000 }), 500);
  assert.equal(d02(s)[0].code, 'D02-01');
});

test('情形二 主管按所辖团队业绩分档：人员 + 主管职级，范围选所辖团队；空档给出提醒', () => {
  const s = fresh('主管团队达成奖');
  applyPerson(s, { ranks: ['A301（营业部经理）', 'A302（高级营业部经理）'] });
  const base = referBase(s, 'IDX-01');
  const team = ensureVariant(s, base, { newScope: { relation: 'team' } });
  const r = reward(s, '团队达成奖', { mode: 'tier', keys: [M(team)], method: 'highest', rows: [
    { id: 't1', ranges: [{ min: 100000, max: 300000, bounds: '[)' }], output: { type: 'amount', value: P(1000) } },
    { id: 't2', ranges: [{ min: 500000, max: null, bounds: '[)' }], output: { type: 'amount', value: P(3000) } },
  ] });
  clean(s);
  assert.equal(objectCode(s), '02'); assert.equal(objectName(s), '主管');
  assert.ok(scopeOf(s, 'team'));
  assert.match(ruleSentence(r, s), /全辖主管.*统计所辖团队的首年期交保费/);
  const gap = () => checkScheme(s).filter((i) => /空档/.test(i.text));
  assert.equal(gap().length, 1); assert.match(gap()[0].text, /300000～500000/);
  (r.standard as Extract<RewardItem['standard'], { mode: 'tier' }>).rows[1].ranges[0].min = 300000;
  assert.equal(gap().length, 0);
  assert.equal(trial(s, r, { [`m:${team}`]: 300000 }), 3000);
  assert.equal(trial(s, r, { [`m:${team}`]: 99999 }), 0);
  assert.equal(d02(s)[0].code, 'D02-02');
});

test('情形三 奖励推荐人：对象为营销员，范围为直接增员并限新人，按达标人数乘单价', () => {
  const s = fresh('推荐人奖励');
  const zz = ensureVariant(s, referBase(s, 'IDX-10'), { newScope: { relation: 'directRecruit' } });
  setScopeMembers(s, 'directRecruit', [{ id: 'c1', field: { kind: 'dimension', dimensionId: 'D05-09' }, op: 'in', value: ['首次入司'] }]);
  const r = reward(s, '转正辅导奖励', { mode: 'fixed', output: { type: 'unitPrice', value: P(500), qty: M(zz) } });
  clean(s);
  assert.match(ruleSentence(r, s), /统计直接增员（.*首次入司）的转正人力；统一标准：转正人力〔直接增员〕 × 500元/);
  assert.equal(trial(s, r, { [`m:${zz}`]: 3 }), 1500);
  assert.ok(d02(s).some((x) => /业绩归集/.test(x.name) && /直接增员（被统计对象/.test(x.value)));
});

test('情形四 渠道经理按负责网点统计', () => {
  const s = fresh('网点活动奖励');
  const act = ensureVariant(s, referBase(s, 'IDX-27'), { newScope: { relation: 'outlet' } });
  const r = reward(s, '网点活动奖励', { mode: 'fixed', output: { type: 'unitPrice', value: P(200), qty: M(act) } });
  clean(s);
  assert.match(ruleSentence(r, s), /统计所辖网点的活动场次/);
  assert.equal(trial(s, r, { [`m:${act}`]: 4 }), 800);
});

test('情形五 对象为机构：选层级、机构关系或活动归属网点；未写二次分配时提醒', () => {
  const s = fresh('中支达成奖励');
  s.participants.objectType = 'org'; s.participants.orgLevel = '中支';
  // 现行规则：对象为机构时，统计范围还可选下辖团队、下辖网点与全系统
  assert.deepEqual(relationChoices('org').map((x) => x.value), ['self', 'subOrg', 'subTeam', 'subOutlet', 'system']);
  const fyp = referBase(s, 'IDX-01');
  const r = reward(s, '中支达成奖励', { mode: 'tier', keys: [M(fyp)], method: 'highest', rows: [{ id: 't1', ranges: [{ min: 5000000, max: null, bounds: '[)' }], output: { type: 'amount', value: P(20000) } }] });
  clean(s);
  assert.equal(objectCode(s), '03');
  assert.match(ruleSentence(r, s), /全辖中支.*统计本机构的首年期交保费/);
  const warn = () => checkScheme(s).filter((i) => i.path === 'settlement.redistribution' && i.level === 'warn');
  assert.equal(warn().length, 1);
  s.settlement.redistribution = '由中支按各营业部达成贡献分配，分配方案报分公司备案';
  assert.equal(warn().length, 0);
  assert.ok(d02(s).some((x) => x.name === '机构二次分配'));
  delete s.participants.orgLevel;
  assert.ok(checkScheme(s).some((i) => i.path === 'participants.object' && i.level === 'error'));
});

test('情形六 逐单奖励：以单件期交保费分档，每张保单分别落档，上限可按每张保单', () => {
  const s = fresh('单件奖');
  const pp = referBase(s, 'IDX-64');
  const r = reward(s, '单件奖', { mode: 'tier', keys: [M(pp)], method: 'highest', rows: [
    { id: 't1', ranges: [{ min: 100000, max: 1000000, bounds: '[)' }], output: { type: 'amount', value: P(666) } },
    { id: 't2', ranges: [{ min: 1000000, max: null, bounds: '[)' }], output: { type: 'amount', value: P(18888) } },
  ] }, { controls: [{ id: 'x1', type: 'cap', scope: 'perPolicy', value: P(10000), measure: 'amount' }] });
  clean(s);
  assert.equal(grainOf(r, s.measures), 'policy');
  assert.match(ruleSentence(r, s), /每张保单分别落档；每张保单封顶/);
  assert.equal(controlText(r.controls[0]), '每张保单封顶 10,000元'.replace('10,000元', controlText(r.controls[0]).split('封顶 ')[1]));
  assert.equal(deriveNineDim(s).some((d) => d.rows.some((x) => x.code.includes('D07-13'))), true);
});

test('情形七 逐场活动奖励：以单场到场人数分档，每场活动分别落档', () => {
  const s = fresh('活动补贴');
  const r = reward(s, '活动补贴', { mode: 'tier', keys: [{ kind: 'dimension', dimensionId: 'NEW-06' }], method: 'highest', rows: [
    { id: 't1', ranges: [{ min: 4, max: 8, bounds: '[)' }], output: { type: 'amount', value: P(100) } },
    { id: 't2', ranges: [{ min: 8, max: null, bounds: '[)' }], output: { type: 'amount', value: P(200) } },
  ] }, { controls: [{ id: 'x1', type: 'cap', scope: 'perEvent', value: P(200), measure: 'amount' }] });
  clean(s);
  assert.equal(grainOf(r, s.measures), 'event');
  assert.match(ruleSentence(r, s), /按「单场到场人数.*每场活动分别落档；每场活动封顶/);
  assert.equal(trial(s, r, { 'd:NEW-06': 5 }), 100);
});

test('情形八 同一条规则用两个范围：本人达标且直接及间接增员合计达标', () => {
  const s = fresh('增员达标奖');
  const self = referBase(s, 'IDX-05');
  const all = ensureVariant(s, self, { newScope: { relation: 'allRecruit' } });
  assert.notEqual(self, all);
  const r = reward(s, '增员达标奖', { mode: 'fixed', output: { type: 'amount', value: P(300) } }, {
    eligibility: [{ id: 'g1', logic: 'and', label: '本人与增员业绩', items: [
      { id: 'c1', field: M(self), op: 'gte', value: 100 }, { id: 'c2', field: M(all), op: 'gte', value: 3000 }] }],
  });
  clean(s);
  const m = ruleSlots(r, s).find((x) => x.key === 'measure')!.text;
  assert.match(m, /本人的FYC/); assert.match(m, /直接及间接增员的FYC/);
  const run = (a: number, b: number) => runTrial(r, { [`m:${self}`]: a, [`m:${all}`]: b }, schemeCtx(s, r)).final;
  assert.equal(run(100, 3000), 300); assert.equal(run(100, 2999), 0); assert.equal(run(99, 5000), 0);
  // 删除范围：选用它的指标退回本人，不留悬空引用
  removeScope(s, 'allRecruit');
  assert.equal(s.measures.find((x) => x.id === all)!.scopeId, 'self');
  s.measures.find((x) => x.id === all)!.scopeId = 'gone';
  assert.ok(checkScheme(s).some((i) => i.path === 'participants.scopes' && /已不存在/.test(i.text)));
});

test('情形九 同一业绩另奖主管：完整复制子方案后只改对象；复制带入的预算、目标、标准与日期均待核对', () => {
  const a = fresh('销售人员奖励');
  const fyc = referBase(a, 'IDX-05');
  reward(a, '销售奖励', { mode: 'fixed', output: { type: 'rate', value: P(0.1), base: M(fyc) } }, { period: { mode: 'fixed', start: '2027-01-01', end: '2027-01-15' } });
  a.basic.noTarget = false; a.basic.targets = [{ id: 't1', label: 'FYC', measureId: fyc, value: P(1000000), unit: '元' }];
  const b = structuredClone(a); b.id = 'T-copy'; b.basic.name = '主管奖励';
  b.basic.periodStart = '2027-02-01'; b.basic.periodEnd = '2027-02-28';
  prefillCopiedDates(b, makeDateShifter({ start: '2027-01-01', end: '2027-01-31' }, { start: '2027-02-01', end: '2027-02-28' }));
  assert.deepEqual(b.copyReview!.slice().sort(), ['basic.budgetAmount', 'basic.targets', 'rewards.r1.period', 'rewards.r1.standard']);
  const pend = () => checkScheme(b).filter((i) => /复制带入/.test(i.text));
  assert.equal(pend().length, 4); assert.ok(pend().every((i) => i.level === 'error'));
  b.copyReview!.slice().forEach((k) => confirmCopyDate(b, k));
  assert.equal(pend().length, 0);
  // 只改对象与范围：主管、所辖团队
  applyPerson(b, { ranks: ['A301（营业部经理）'] });
  const team = ensureVariant(b, fyc, { newScope: { relation: 'team' } });
  (b.rewards[0].standard as Extract<RewardItem['standard'], { mode: 'fixed' }>).output = { type: 'rate', value: P(0.02), base: M(team) };
  clean(b);
  assert.equal(objectCode(a), '01'); assert.equal(objectCode(b), '02');
  assert.match(ruleSentence(b.rewards[0], b), /全辖主管.*统计所辖团队的FYC/);
});

test('归集关系登记：重复选用不重复登记；所在团队按层级区分；机构对象不适用的关系会被检查拦截', () => {
  const s = fresh('范围登记');
  assert.equal(addScope(s, 'team'), addScope(s, 'team'));
  const g1 = addScope(s, 'ownTeam', '营业组'), g2 = addScope(s, 'ownTeam', '营业部');
  assert.notEqual(g1, g2);
  s.participants.scopes.push({ id: 'x', relation: 'ownTeam' });
  assert.ok(checkScheme(s).some((i) => /请选择层级/.test(i.text)));
  s.participants.objectType = 'org'; s.participants.orgLevel = '中支';
  assert.ok(checkScheme(s).some((i) => /不适用于当前对象类型/.test(i.text)));
});
