/** 统计范围与统计方式专项（规范 V1.1）：统计对象分组与成员范围、统计方式、个人考核期、计奖单位、鑫人力两个样例 */
import { buildSeed } from '@/mock/lifecycle';
import { addXinExamples, XIN_IDS } from '@/mock/xinExamples';
import { checkScheme } from '@/utils/checks';
import { periodText, rewardNarrative, ruleSlots, schemeCtx, fieldLabel } from '@/utils/describe';
import { runTrial } from '@/utils/trial';
import { SCOPE_GROUPS, addScope, canPickMember, ensureVariant, measureNature, periodAggOptions, periodAggText, relationChoices, scopeGroupOf, scopeLevels, scopeName, scopeMember, wholeMonths } from '@/utils/fixedRules';
import { dimensions } from '@/mock/library';
import type { Scheme } from '@/types/scheme';

const ok = (c: boolean, n: string, x: unknown = '') => console.log(c ? 'PASS' : 'FAIL', n, c ? '' : JSON.stringify(x));
const w = buildSeed();
addXinExamples(w, '2026-12-08 10:00');
const E = w.schemes.find((s) => s.id === XIN_IDS.E)!, F = w.schemes.find((s) => s.id === XIN_IDS.F)!;
ok(!!E && !!F && [E, F].every((s) => s.status === 'draft' && w.lc.runtimes.some((r) => r.schemeId === s.id)), '两个草稿已加入并挂在主方案下');
addXinExamples(w, '2026-12-08 11:00');
ok(w.schemes.filter((s) => s.id === XIN_IDS.E).length === 1, '重复补入不重复添加');

/* 统计对象 */
const person = relationChoices('person').map((x) => x.value), org = relationChoices('org').map((x) => x.value);
ok(!person.includes('allRecruit') && !person.includes('directGroup') && !person.includes('system') && !person.includes('subOrg'), '人员对象新选择框不列抽样无依据的关系', person);
ok(org.join() === 'self,subOrg,subTeam,subOutlet,system', '机构对象可选：本机构、下辖机构、下辖团队、下辖网点、全系统', org);
ok(person.every((r) => SCOPE_GROUPS.person.includes(scopeGroupOf(r))) && org.every((r) => SCOPE_GROUPS.org.includes(scopeGroupOf(r))), '分组覆盖全部可选关系');
ok(!JSON.stringify(SCOPE_GROUPS).match(/往上|往下|所属|其他/), '分组名不含非正式用语', SCOPE_GROUPS);
ok(scopeName({ relation: 'ownTeam', level: '营业组', member: 'leader' }, 'person') === '所在营业组 · 主管本人', '所在营业组 · 主管本人');
ok(scopeName({ relation: 'ownTeam', level: '营业组', excludeSelf: true }, 'person') === '所在营业组 · 不含主管本人', '旧数据“排除本人”读作不含主管本人');
ok(scopeName({ relation: 'outlet' }, 'person') === '所辖网点' && scopeName({ relation: 'ownOrg', level: '中支' }, 'person') === '所在中支', '用原文叫法：所辖网点、所在中支');
ok(scopeName({ relation: 'directGroup' }, 'person') === '直辖组' && scopeName({ relation: 'allRecruit' }, 'person') === '直接及间接增员', '旧关系照常回显');
ok(canPickMember({ relation: 'self' }, 'org') && !canPickMember({ relation: 'self' }, 'person') && !canPickMember({ relation: 'directRecruit' }, 'person'), '成员范围只在团队或机构出现');
ok(scopeLevels('ownTeam', '个险').join() === '营业组,营业部,营业区' && scopeLevels('ownTeam', '银代').includes('网点'), '“网点”层级只在银代、财富列示');
const s1 = structuredClone(E);
const a = addScope(s1, 'ownTeam', '营业组', 'exceptLeader'), b = addScope(s1, 'ownTeam', '营业组', 'exceptLeader');
ok(a === b && scopeMember(s1.participants.scopes.find((x) => x.id === a)) === 'exceptLeader' && a !== 'ownTeam' && a !== 'ownTeam-leader', '按成员范围区分统计范围，相同的不重复登记');
const v = ensureVariant(s1, 'FYC', { newScope: { relation: 'ownTeam', level: '营业组', member: 'leader' } });
ok(s1.measures.find((m) => m.id === v)?.scopeId === 'ownTeam-leader', '调整窗口选“主管本人”复用已登记范围');

/* 统计方式 */
const fyc = E.measures.find((m) => m.id === 'FYC')!;
ok(measureNature({ ...fyc, name: '首年佣金（FYC)' }) === 'flow' && periodAggOptions('flow').join() === 'sum,monthAvg', 'FYC 为流量类：累计（默认）、月均');
ok(measureNature({ ...fyc, name: '月末在册人力' }) === 'stock' && periodAggOptions('stock').join() === 'end,monthAvg', '在册人力为存量类：期末（默认）、月均');
const xinF = F.measures.find((m) => m.id === 'XIN')!;
ok(measureNature(xinF) === 'flow' && xinF.periodAgg === 'monthAvg' && periodAggText(xinF) === '月均', '鑫人力（达标人数）可取月均', { n: measureNature(xinF), a: xinF.periodAgg });
ok(measureNature({ ...fyc, aggregate: 'ratio', unitLabel: '%' }) === 'ratio' && !periodAggOptions('ratio').length, '比率类不显示统计方式');
ok(periodAggText({ ...fyc, periodAgg: 'sum' }) === '' && periodAggText({ ...fyc, periodAgg: 'monthAvg' }) === '月均', '显示文字只写非默认值');
ok(wholeMonths(F, undefined) && !wholeMonths(F, { mode: 'fixed', start: '2026-06-01', end: '2026-06-22' }) && !wholeMonths(F, { mode: 'fixed', start: '2026-06-01', end: '2026-06-30' }), '月均只适用于跨月的完整自然月');
const vf = ensureVariant(structuredClone(F), 'XIN', { periodAgg: null });
ok(vf !== 'XIN', '改统计方式另存取值，不影响原取值');

/* 统计期间 */
ok(periodText({ mode: 'relative', anchorDimensionId: 'D05-03', rule: '', offset: { from: 1, to: 3, unit: 'month' } }) === '签约日起第1至第3个考核月', '个人考核期文字', periodText({ mode: 'relative', anchorDimensionId: 'D05-03', rule: '', offset: { from: 1, to: 3, unit: 'month' } }));
ok(periodText({ mode: 'relative', anchorDimensionId: 'NEW-08', rule: '', offset: { from: 1, to: 1, unit: 'quarter' } }) === '上岗日期起第1个考核季', '考核季、上岗日期');
ok(periodText({ mode: 'fixed', start: '2026-06-08', end: '2026-06-08' }) === '2026-06-08当日', '单日显示“当日”');
ok(['NEW-08', 'NEW-09', 'NEW-10', 'NEW-11', 'NEW-12', 'NEW-13'].every((id) => dimensions.some((d) => d.id === id)), '新增人员属性：上岗、定级、结训日期，所在营业部类型，营业组无主管，新人责任津贴资格');

/* E 鑫人力：四个奖励项 */
const trial = (s: Scheme, rid: string, inp: Record<string, unknown>) => { const r = s.rewards.find((x) => x.id === rid)!; return runTrial(r, inp as never, schemeCtx(s, r), { schemeEligibility: s.participants.eligibility }); };
const errs = (s: Scheme) => checkScheme(s).filter((i) => i.level === 'error').map((i) => i.text);
ok(!errs(E).length, 'E 配置检查无错误', errs(E));
ok(!errs(F).length, 'F 配置检查无错误', errs(F));
ok(trial(E, 'daxin', { 'm:FYC': 3200 }).final === 1200 && trial(E, 'daxin', { 'm:FYC': 2800 }).final === 0, 'E 达鑫 1,200 元');
ok(trial(E, 'shift', { 'r:daxin': 1200, 'm:FYC_MAY': 3500, 'm:FYC_22': 3100, 'd:D05-03': '2025-01-01' }).final === 240, 'E 平移：5月达鑫且22日前达鑫 → 240', trial(E, 'shift', { 'r:daxin': 1200, 'm:FYC_MAY': 3500, 'm:FYC_22': 3100, 'd:D05-03': '2025-01-01' }).steps.map((x) => x.detail));
ok(trial(E, 'shift', { 'r:daxin': 1200, 'm:FYC_MAY': 1000, 'm:FYC_22': 3100, 'd:D05-03': '2026-04-15' }).final === 240, 'E 平移：二季度入司新人也享受');
ok(trial(E, 'shift', { 'r:daxin': 1200, 'm:FYC_MAY': 1000, 'm:FYC_22': 3100, 'd:D05-03': '2025-01-01' }).final === 0, 'E 平移：5月未达鑫、非新人不享受');
ok(trial(E, 'shift', { 'r:daxin': 0, 'm:FYC_MAY': 3500, 'm:FYC_22': 3100, 'd:D05-03': '2025-01-01' }).final === 0, 'E 未达鑫者平移为 0');
ok(trial(E, 'lead', { 'r:daxin': 1200, 'm:FYC_LEAD8': 3000, 'm:FYC_LEAD15': 3600 }).final === 360, 'E 主管 8 日前达鑫 → 360');
ok(trial(E, 'lead', { 'r:daxin': 1200, 'm:FYC_LEAD8': 2000, 'm:FYC_LEAD15': 3600 }).final === 240, 'E 主管 15 日前达鑫 → 240');
ok(trial(E, 'sanyou', { 'r:daxin': 1200, 'm:XIN_GROUP': 3, 'd:NEW-12': false }).final === 240 && trial(E, 'sanyou', { 'r:daxin': 1200, 'm:XIN_GROUP': 3, 'd:NEW-12': true }).final === 0, 'E 三优组：达鑫人力≥3且非无主管营业组 → 240');
const lead = E.rewards.find((r) => r.id === 'lead')!;
const leadText = JSON.stringify(ruleSlots(lead, E)) + rewardNarrative(lead, E).map((x) => x.lines.join('')).join('');
ok(leadText.includes('所在营业组 · 主管本人'), 'E 说明文字写出“所在营业组 · 主管本人”', leadText.slice(0, 400));
const sh = E.rewards.find((r) => r.id === 'shift')!;
ok(fieldLabel({ kind: 'measure', measureId: 'FYC_MAY' }, { ...schemeCtx(E, sh), reviewUse: 'reward' } as never).includes('2026-05-01 至 2026-05-31'), 'E 5月FYC 显示指定起止日期');

/* 计奖单位：逐个下辖团队 */
const s2 = structuredClone(F);
s2.rewards[0].calculationGrain = 'unit';
ok(errs(s2).some((t) => t.includes('下辖团队或网点')), '计奖单位未选范围时提示');
s2.rewards[0].calculationScopeId = addScope(s2, 'subTeam', '营业部');
ok(!errs(s2).length, '选下辖营业部后无错误', errs(s2));
ok(JSON.stringify(ruleSlots(s2.rewards[0], s2)).includes('按每个营业部'), '说明文字：按每个营业部计奖');
