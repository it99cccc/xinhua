/** 目标达成率、达标次数、档内递增：样例方案金额、取值口径、导入、说明文字与配置检查 */
import { buildSeed } from '@/mock/lifecycle';
import { addRateStepExamples, RATE_STEP_IDS, januaryPlans } from '@/mock/rateStepExamples';
import { checkScheme } from '@/utils/checks';
import { rewardNarrative, schemeCtx, schemeTargetLines, standardText, controlText, fieldLabel, fieldUnit } from '@/utils/describe';
import { runTrial, collectTrialFields, targetActualKey, targetValueKey, type Inputs } from '@/utils/trial';
import { parseOrgTargetTable, resolveTargetValue, targetScopeOrgIds } from '@/utils/targetRate';
import { countAchieved, withCount } from '@/utils/achieveCount';
import { ensureVariant, isLegacyStatMode, statModeOptions, statModeText } from '@/utils/fixedRules';
import { commonDef, defKey, defLines, isBareDef, referIndicator, saveIndicator, suggestName } from '@/utils/indicatorLib';
import { commonById } from '@/mock/library';
import { USERS } from '@/mock/users';
import { WANC_INDICATOR_NAME, upgradeWancExample } from '@/mock/rateStepExamples';
import type { Scheme } from '@/types/scheme';

const ok = (c: boolean, n: string, x: unknown = '') => console.log(c ? 'PASS' : 'FAIL', n, c ? '' : JSON.stringify(x));
const w = buildSeed();
addRateStepExamples(w, '2026-12-07 10:00');
const get = (id: string) => w.schemes.find((s) => s.id === id)!;
const A = get(RATE_STEP_IDS.A), B = get(RATE_STEP_IDS.B), C = get(RATE_STEP_IDS.C), D = get(RATE_STEP_IDS.D);
ok(!!A && !!B && !!C && !!D, '四个样例草稿已加入');
ok([A, B, C, D].every((s) => s.status === 'draft' && w.lc.runtimes.some((r) => r.schemeId === s.id)), '均为草稿并挂在主方案下');
ok([A, B, C, D].every((s) => !/样例|演示|测试/.test(s.basic.name)), '名称为正式业务名');
addRateStepExamples(w, '2026-12-07 11:00');
ok(w.schemes.filter((s) => s.id === RATE_STEP_IDS.A).length === 1, '重复补入不重复添加');

const trial = (s: Scheme, rid: string, inp: Inputs, orgId?: string) => {
  const r = s.rewards.find((x) => x.id === rid)!;
  return runTrial(r, inp, schemeCtx(s, r), { schemeEligibility: s.participants.eligibility, orgId });
};
const W = 10000;

/* C 竞赛保费奖：档内递增 */
const cases: [number, number][] = [[150, 130000], [180, 160000], [200, 200000], [260, 245000], [1000, 1000000], [1100, 1075000], [90, 60000]];
for (const [x, want] of cases) {
  const res = trial(C, 'race', { 'm:PREM': x * W });
  ok(res.final === want, `C 保费 ${x} 万 → ${want}`, { final: res.final, steps: res.steps.filter((s) => s.tierOutcome === 'matched') });
}
const cText = standardText(C.rewards[0].standard, schemeCtx(C, C.rewards[0])).join('\n');
ok(cText.includes('档内每满 20万元 加 1.5万元') && !cText.split('\n')[1].includes('档内每满'), 'C 说明文字：100 万档起列出档内递增', cText);
let cs = structuredClone(C);
const tierStd = cs.rewards[0].standard as Extract<Scheme['rewards'][number]['standard'], { mode: 'tier' }>;
tierStd.rows[3].stepUp = { size: null, add: 15000 };
ok(checkScheme(cs).some((i) => i.level === 'error' && i.text.includes('档内递增')), '检查：档内递增缺“每满”数值', checkScheme(cs).filter((i) => i.level === 'error').map((i) => i.text));
cs = structuredClone(C);
(cs.rewards[0].standard as typeof tierStd).rows[3].output = { type: 'rate', base: { kind: 'measure', measureId: 'PREM' }, value: { kind: 'single', value: 0.01 } };
ok(checkScheme(cs).some((i) => i.level === 'error' && i.text.includes('仅适用于')), '检查：非定额档位不可设档内递增');

/* A 健康险专项：分机构目标、按目标达成率分档 */
const fee = (orgId: string, actual: number, ten: number) => {
  const inp = { [targetActualKey('health')]: actual * W, 'm:HEALTH10': ten * W };
  const a = trial(A, 'incentive', inp, orgId), b = trial(A, 'support', inp, orgId);
  return { a, b, total: a.final != null && b.final != null ? a.final + b.final : null };
};
const hz = fee('ZJ-HZ', 1300, 1100);
ok(Math.abs((hz.total ?? 0) - 1100000) < 0.01, 'A 杭州 实际1300万、十年期1100万 → 费用110万', { a: hz.a.final, b: hz.b.final });
ok(hz.a.steps.some((s) => s.detail.includes('104.42%')), 'A 杭州达成率 104.42%', hz.a.steps.map((s) => s.detail));
const qz = fee('ZJ-QZ', 105, 90);
ok(Math.abs((qz.total ?? 0) - 36000) < 0.01 && qz.a.final === 0, 'A 衢州 达成率75% → 专项激励0、费用3.6万', { a: qz.a.final, b: qz.b.final });
ok(trial(A, 'incentive', { [targetActualKey('health')]: 1300 * W, 'm:HEALTH10': 1100 * W }).final === null, 'A 未选所属机构时无法计算');
const manual = trial(A, 'incentive', { [targetActualKey('health')]: 1300 * W, [targetValueKey('health')]: 1000 * W, 'm:HEALTH10': 1100 * W });
ok(Math.abs((manual.final ?? 0) - 660000) < 0.01, 'A 手工填写目标值也可试算', manual.final);
const total = (A.basic.targets[0].value as { rows: { value: number }[] }).rows.reduce((x, r) => x + r.value, 0);
ok(total === 4748 * W, 'A 分机构目标合计 4748 万', total);
const aIssues = checkScheme(A).filter((i) => i.level === 'error');
ok(!aIssues.length, 'A 配置检查无错误', aIssues.map((i) => i.text));
const aFields = collectTrialFields(A.rewards[0], A.participants.eligibility, undefined, A);
ok(aFields.some((f) => f.key === targetActualKey('health')) && aFields.some((f) => f.key === targetValueKey('health')), 'A 试算输入：实际值与目标值');
const aLabel = fieldLabel({ kind: 'target', targetId: 'health', part: 'rate' }, schemeCtx(A, A.rewards[0]));
ok(aLabel === '健康险首年期交保费目标达成率', '派生量名称', aLabel);
const aLines = schemeTargetLines(A, true).join('\n');
ok(aLines.includes('健康险首年期交保费目标达成率 = 本机构的') && aLines.includes('目标来源：'), 'A 方案目标说明列出达成率口径', aLines);
const aNarr = rewardNarrative(A.rewards[0], A).flatMap((x) => x.lines).join('\n');
ok(aNarr.includes('按「健康险首年期交保费目标达成率」分档'), 'A 奖励项说明：按目标达成率分档', aNarr);

/* 检查：目标缺值 */
let ax = structuredClone(A);
(ax.basic.targets[0].value as { rows: { orgId: string; value: number | null }[] }).rows[8].value = null;
ok(checkScheme(ax).some((i) => i.level === 'error' && i.path === 'basic.targets.health' && i.text.includes('衢州')), '检查：分机构目标缺值报错', checkScheme(ax).filter((i) => i.level === 'error').map((i) => i.text));
ax = structuredClone(A);
ax.basic.targets[0].value = { kind: 'single', value: null };
ok(checkScheme(ax).some((i) => i.level === 'error' && i.text.includes('用于计算目标达成率，请填写目标值')), '检查：目标值未填报错');
ax = structuredClone(A);
ax.basic.targets = [];
ok(checkScheme(ax).some((i) => i.level === 'error' && (i.text.includes('方案目标已删除') || i.text.includes('请选择'))), '检查：引用的目标已删除');

/* 达成率按所属机构取值（对象为人员） */
const px = structuredClone(A);
px.participants.objectType = 'person'; delete px.participants.orgLevel;
const t0 = px.basic.targets[0];
const viaParent = resolveTargetValue(px, t0, 'ZJ-HZ');
ok(viaParent.value === 1245 * W && viaParent.orgId === 'ZJ-HZ', '人员：取所属中支目标', viaParent);
t0.personLevel = '分公司';
const branch = resolveTargetValue(px, t0, 'ZJ-HZ');
ok(branch.value === 4748 * W && branch.orgId === 'ZJ', '人员：指定按分公司取值时合计各中支目标', branch);
const pr = runTrial(px.rewards[0], { [targetActualKey('health')]: 5000 * W, 'm:HEALTH10': 100 * W }, schemeCtx(px, px.rewards[0]), { orgId: 'ZJ-HZ' });
ok(pr.steps.some((s) => s.detail.includes('105.31%')) && Math.abs((pr.final ?? 0) - 60000) < 0.01, '人员：按所属分公司达成率 105.31% 落档', pr.steps.map((s) => s.detail));

/* 导入机构目标表 */
const pasted = parseOrgTargetTable('机构\t目标（万元）\n杭州\t1245\n温州中支\t713\n湖州 564\n宁波\t600\n全省\t4748', targetScopeOrgIds(A), W);
ok(pasted.rows.length === 3 && pasted.rows[0].orgId === 'ZJ-HZ' && pasted.rows[1].value === 713 * W, '导入：按名称匹配机构', pasted);
ok(pasted.unmatched.length === 1 && pasted.unmatched[0].includes('宁波') && pasted.total === 4748 * W, '导入：未匹配行与合计行', pasted);

/* B 首月大单：达成率直接作系数；超额达成部分计提 */
const plans = new Map(januaryPlans());
const [org, plan] = [...plans.entries()][0];
const big = trial(B, 'bigcase', { [targetActualKey('jan')]: plan * 0.88, 'm:POLICY': 100000, 'd:D04-05': 5 }, org);
ok(Math.abs((big.final ?? 0) - 100000 * 0.03 * 0.88) < 0.01, 'B 单件10万×3%×达成率系数0.88', { final: big.final, steps: big.steps.map((s) => s.detail) });
const big2 = trial(B, 'bigcase', { [targetActualKey('jan')]: plan * 0.6, 'm:POLICY': 100000, 'd:D04-05': 5 }, org);
ok(big2.final === 0, 'B 达成率低于70% → 系数0', big2.final);
const ex = trial(B, 'excess', { [targetActualKey('jan')]: plan * 1.25 }, org);
ok(Math.abs((ex.final ?? 0) - plan * 0.25 * 0.08) < 0.01, 'B 达成率125% → 超额部分×8%', ex.final);
ok(trial(B, 'excess', { [targetActualKey('jan')]: plan }, org).final === 0, 'B 恰好达成100% 不计提');
const bIssues = checkScheme(B).filter((i) => i.level === 'error');
ok(!bIssues.length, 'B 配置检查无错误', bIssues.map((i) => i.text));
ok(targetScopeOrgIds(B).length === plans.size, 'B 分公司对象按分公司下达目标', targetScopeOrgIds(B).length);
const bCoef = controlText(B.rewards[0].controls[0], schemeCtx(B, B.rewards[0]));
ok(bCoef.includes('按「1月首年期交月度计划目标达成率」查系数表') && bCoef.includes('按实际百分比'), 'B 系数说明文字', bCoef);

/* D 持续万C：引用达标统计类指标“持续万C连续达标月数”
 * 原样例以统计方式“达标次数”配置；按“改变计量单位的是指标”的规则改为指标构建方式（达标统计），断言随之更新，金额不变。 */
for (const [n, want] of [[1, 0], [2, 1000], [11, 1500], [15, 2000]] as const) {
  const res = trial(D, 'wanc', { 'm:FYC': 12000, 'm:FYC_TIMES': n });
  ok(res.final === want, `D 连续 ${n} 次 → ${want}`, res);
}
ok(trial(D, 'wanc', { 'm:FYC': 8000, 'm:FYC_TIMES': 15 }).final === 0, 'D 当月FYC不足1万不发');
const dm = D.measures.find((m) => m.id === 'FYC_TIMES')!;
ok(dm.source.countOf?.kind === 'periods' && dm.source.countOf.value === 10000 && dm.source.countOf.streak === 'consecutive' && dm.countFrom === '2024-01' && dm.unitLabel === '次' && !dm.statMode && dm.ref?.name === WANC_INDICATOR_NAME,
  'D 引用达标统计指标，起算月份 2024-01', dm);
const dLabel = fieldLabel({ kind: 'measure', measureId: 'FYC_TIMES' }, schemeCtx(D, D.rewards[0]));
ok(dLabel === '持续万C连续达标月数（自2024年1月起算，截至当月）', 'D 达标次数说明文字', dLabel);
ok(fieldUnit({ kind: 'measure', measureId: 'FYC_TIMES' }, schemeCtx(D, D.rewards[0])) === '次', 'D 单位为次');
ok(statModeText(dm, D, dm.unitLabel, D.rewards[0]) === '', 'D 统计方式为合计（达标次数在指标中定义）');
const dNarr = rewardNarrative(D.rewards[0], D).flatMap((x) => x.lines).join('\n');
ok(dNarr.includes('持续万C连续达标月数'), 'D 奖励项说明引用指标名', dNarr);
const dIssues = checkScheme(D).filter((i) => i.level === 'error');
ok(!dIssues.length, 'D 配置检查无错误', dIssues.map((i) => i.text));
ok(checkScheme(D).some((i) => i.level === 'info' && i.text.includes('自方案期间之前起算')), 'D 提示须取得起算以来逐月数据');
let dx = structuredClone(D);
let dmx = dx.measures.find((m) => m.id === 'FYC_TIMES')!;
dmx.source.countOf!.value = null;
ok(checkScheme(dx).some((i) => i.level === 'error' && i.text.includes('达标门槛未填写')), '检查：达标门槛未填写');
dx = structuredClone(D); dmx = dx.measures.find((m) => m.id === 'FYC_TIMES')!;
dmx.countFrom = '2025-09';
ok(checkScheme(dx).some((i) => i.level === 'warn' && i.text.includes('晚于方案期间起点')), '检查：起算月份晚于方案期间起点');

/* 旧写法：统计方式“达标次数”照常回显与试算（不迁移） */
{
  const old = structuredClone(D);
  const fycM = old.measures.find((m) => m.id === 'FYC')!;
  const i = old.measures.findIndex((m) => m.id === 'FYC_TIMES');
  old.measures[i] = { ...structuredClone(fycM), id: 'FYC_TIMES', statMode: { kind: 'achieveCount', unit: 'month', op: '≥', value: 10000, mode: 'consecutive', from: '2024-01' } };
  for (const [n, want] of [[2, 1000], [11, 1500], [15, 2000]] as const) ok(trial(old, 'wanc', { 'm:FYC': 12000, 'm:FYC_TIMES': n }).final === want, `旧写法 连续 ${n} 次 → ${want}`);
  const om = old.measures[i];
  const oLabel = fieldLabel({ kind: 'measure', measureId: 'FYC_TIMES' }, schemeCtx(old, old.rewards[0]));
  ok(oLabel.includes('≥ 10,000元的连续达标月数（自2024年1月起算，截至当月）'), '旧写法 说明文字', oLabel);
  ok(statModeText(om, old, om.unitLabel, old.rewards[0]).startsWith('达标次数：') && isLegacyStatMode(om), '旧写法 统计方式文字（只读）');
  ok(!checkScheme(old).some((x) => x.level === 'error'), '旧写法 配置检查无错误', checkScheme(old).filter((x) => x.level === 'error').map((x) => x.text));
  ok(statModeText({ scopeId: 'self', statMode: { kind: 'count', op: '≥', value: 3 } }, old, '人').includes('达标') && isLegacyStatMode({ statMode: { kind: 'count', op: '≥', value: 3 } }), '旧写法 达标人数回显');
  // 升级已保存数据：只替换仍为旧写法的持续万C草稿
  const w2 = buildSeed();
  addRateStepExamples(w2, '2026-12-07 10:00');
  const j = w2.schemes.findIndex((s) => s.id === RATE_STEP_IDS.D);
  w2.schemes[j] = old;
  const others = JSON.stringify(w2.schemes.filter((s) => s.id !== RATE_STEP_IDS.D));
  ok(upgradeWancExample(w2, '2026-12-08 09:00') === true, '升级：旧写法样例被替换');
  const up = w2.schemes.find((s) => s.id === RATE_STEP_IDS.D)!;
  ok(up.measures.some((m) => m.id === 'FYC_TIMES' && m.source.countOf && m.countFrom === '2024-01'), '升级后为达标统计指标');
  ok(JSON.stringify(w2.schemes.filter((s) => s.id !== RATE_STEP_IDS.D)) === others, '升级不改动其他方案');
  ok(upgradeWancExample(w2, '2026-12-08 09:05') === false, '升级：已是新写法不重复替换');
  ok(w2.lc.indicators.filter((x) => x.name === WANC_INDICATOR_NAME).length === 1, '升级：指标不重复建立');
  ok(trial(up, 'wanc', { 'm:FYC': 12000, 'm:FYC_TIMES': 11 }).final === 1500, '升级后试算不变');
}

/* 达标统计：指标构建、名称、查重 */
{
  const u = USERS.find((x) => x.id === 'u-hb-1')!;
  const c01 = commonById('C-01')!;
  const fycBase = { kind: 'common' as const, id: c01.id, name: 'FYC', unit: '元' };
  const per = withCount(commonDef(c01, '个险'), { base: fycBase, op: '≥', value: 10000, kind: 'periods', unit: 'month', streak: 'consecutive' });
  ok(suggestName(per) === 'FYC≥10,000元连续达标月数' && per.unitLabel === '次', '达标次数：名称与单位', suggestName(per));
  const cum = withCount(per, { ...per.source.countOf!, streak: 'cumulative', unit: 'quarter' });
  ok(suggestName(cum) === 'FYC≥10,000元累计达标季数', '累计达标季数名称', suggestName(cum));
  const ppl = withCount(per, { base: { ...fycBase, name: '期交保费' }, op: '≥', value: 50000, kind: 'objects', objectUnit: '人' });
  ok(suggestName(ppl) === '期交保费≥50,000元达标人数' && ppl.unitLabel === '人' && !ppl.source.countOf!.unit, '达标人数：名称与单位', ppl);
  const dept = withCount(ppl, { ...ppl.source.countOf!, objectUnit: '营业部' });
  ok(suggestName(dept).endsWith('达标营业部个数') && dept.unitLabel === '个', '达标个数：名称与单位', suggestName(dept));
  ok(!isBareDef(per) && defKey(per) !== defKey(commonDef(c01, '个险')) && defKey(per) !== defKey(cum) && defKey(ppl) !== defKey(dept), '查重键区分基础指标与各种统计方式');
  ok(defLines(per).some((l) => l.label === '构成方式' && l.text.startsWith('达标次数')) && defLines(ppl).some((l) => l.text.includes('取值为 1 或 0')), '口径全文');
  const w3 = buildSeed();
  const ctx = { w: w3, user: u, now: '2026-12-08 09:00' };
  const id = saveIndicator(ctx, { name: '万C连续达标月数（测试）', level: 'mine', channel: '个险', def: per });
  ok(!!id && w3.lc.indicators.find((x) => x.id === id)?.def.source.countOf?.kind === 'periods', '保存达标统计指标');
  let dupMsg = '';
  try { saveIndicator(ctx, { name: '另一个名称', level: 'mine', def: per }); } catch (e) { dupMsg = (e as Error).message; }
  ok(dupMsg.includes('口径相同'), '查重：同口径不能重复建立', dupMsg);
  const id2 = saveIndicator(ctx, { name: '万C累计达标季数（测试）', level: 'mine', def: cum });
  ok(!!id2, '不同统计方式可另建');
  let noValue = '';
  try { saveIndicator(ctx, { name: '缺门槛', level: 'mine', def: withCount(per, { ...per.source.countOf!, value: null }) }); } catch (e) { noValue = (e as Error).message; }
  ok(noValue.includes('达标门槛'), '保存：门槛未填', noValue);
  // 方案中：达标人数指标统计本人时提示 0/1；起算月份为取值（另存一份取值）
  const s = structuredClone(D);
  const vid = ensureVariant(s, 'FYC_TIMES', { countFrom: '2024-06' });
  ok(vid !== 'FYC_TIMES' && s.measures.find((m) => m.id === vid)?.countFrom === '2024-06' && ensureVariant(s, 'FYC_TIMES', { countFrom: '2024-06' }) === vid, '起算月份作为取值另存，重复选择复用');
  const pplId = saveIndicator(ctx, { name: '期交保费达标人数（测试）', level: 'mine', def: ppl });
  const s2 = structuredClone(D);
  const mid = referIndicator(s2, w3.lc.indicators.find((x) => x.id === pplId)!, w3.lc.indicators);
  s2.rewards[0].standard = { mode: 'tier', keys: [{ kind: 'measure', measureId: mid }], method: 'highest', rows: [{ id: 'r', ranges: [{ min: 3, max: null, bounds: '[)' }], output: { type: 'amount', value: { kind: 'single', value: 500 } } }] };
  ok(checkScheme(s2).some((i) => i.level === 'info' && i.text.includes('取值为 1 或 0')), '达标人数统计本人时提示');
  ok(trial(s2, 'wanc', { 'm:FYC': 12000, [`m:${mid}`]: 4 }).final === 500, '达标人数可直接输入人数试算');
}

/* 调整窗口：统计方式只剩合计类 */
ok(JSON.stringify(statModeOptions('人').map((o) => o.label)) === '["合计","按每人统计"]', '统计方式选项（人）', statModeOptions('人'));
ok(JSON.stringify(statModeOptions('网点').map((o) => o.label)) === '["合计","按每个网点统计"]' && statModeOptions('').length === 1, '统计方式选项（网点、本人）');
ok(!['人', '网点', '营业部', ''].some((u) => statModeOptions(u).some((o) => /达标/.test(o.label))), '统计方式不含达标人数、达标次数');
const mode = { kind: 'achieveCount' as const, unit: 'month' as const, op: '≥' as const, value: 10000, mode: 'consecutive' as const };
ok(countAchieved(mode, [12000, 9000, 11000, 15000, 10000]) === 3, '连续达标：从末期往前数');
ok(countAchieved({ ...mode, mode: 'cumulative' }, [12000, 9000, 11000, 15000, 10000]) === 4, '累计达标：合计达标期数');
const cIssues = checkScheme(C).filter((i) => i.level === 'error');
ok(!cIssues.length, 'C 配置检查无错误', cIssues.map((i) => i.text));

/* 旧写法：条件 targetId、系数 targetId 回显与试算不变 */
const old = w.schemes.find((s) => s.rewards.some((r) => r.controls.some((c) => c.type === 'coefficient' && c.targetId)));
if (old) {
  const r = old.rewards.find((x) => x.controls.some((c) => c.type === 'coefficient' && c.targetId))!;
  const c = r.controls.find((x) => x.type === 'coefficient' && x.targetId)!;
  const text = controlText(c, schemeCtx(old, r));
  ok(text.includes('达成率'), '旧系数写法回显', text);
} else {
  // 种子数据不含旧写法时按原结构构造
  const s = structuredClone(A);
  const r = s.rewards[1];
  r.controls = [{ id: 'old', type: 'coefficient', label: '达成系数', keyRef: { kind: 'measure', measureId: 'HEALTH' }, targetId: 'health', table: [
    { range: { min: null, max: 80, bounds: '[)' }, factor: 0 }, { range: { min: 80, max: null, bounds: '[)' }, factor: 1, useActualRate: true }] }];
  const text = controlText(r.controls[0], schemeCtx(s, r));
  ok(text.includes('健康险首年期交保费达成率'), '旧系数写法回显', text);
  const res = runTrial(r, { 'm:HEALTH10': 1000 * W, 'm:HEALTH': 1120.5 * W }, schemeCtx(s, r), { orgId: 'ZJ-HZ' });
  ok(Math.abs((res.final ?? 0) - 1000 * W * 0.04 * 0.9) < 0.01, '旧系数写法试算不变（达成率90%）', res);
}
const oldCond = structuredClone(A);
oldCond.rewards[1].eligibility = [{ id: 'g', logic: 'and', items: [{ id: 'c', field: { kind: 'measure', measureId: 'HEALTH' }, op: 'gte', targetId: 'health' }] }];
const ctxOld = schemeCtx(oldCond, oldCond.rewards[1]);
ok(rewardNarrative(oldCond.rewards[1], oldCond).flatMap((x) => x.lines).join().includes('方案目标「健康险首年期交保费」'), '旧条件写法回显');
const below = runTrial(oldCond.rewards[1], { 'm:HEALTH': 1000 * W, 'm:HEALTH10': 100 * W }, ctxOld, { orgId: 'ZJ-HZ' });
const above = runTrial(oldCond.rewards[1], { 'm:HEALTH': 1300 * W, 'm:HEALTH10': 100 * W }, ctxOld, { orgId: 'ZJ-HZ' });
ok(below.final === 0 && Math.abs((above.final ?? 0) - 40000) < 0.01, '旧条件写法试算不变', { below: below.final, above: above.final });

/* 执行监控：分机构下达的方案目标，各机构目标取下达值，达成合计等于方案达成 */
{
  const { boardOf } = await import('@/utils/monitor');
  const { TODAY } = await import('@/mock/lifecycle');
  const { resolveOrgParameter } = await import('@/utils/orgParameter');
  const run = w.schemes.find((s) => s.basic.targets[0]?.value.kind === 'byOrg' && w.lc.runtimes.some((r) => r.schemeId === s.id && r.kind === 'rule') && ['running', 'settling'].includes(s.status));
  if (!run) ok(false, '监控：找不到分机构目标的执行中方案');
  else {
    const rt = w.lc.runtimes.find((r) => r.schemeId === run.id)!;
    const b = boardOf(w.lc, run, rt, TODAY);
    const pv = run.basic.targets[0].value as Extract<Scheme['basic']['targets'][number]['value'], { kind: 'byOrg' }>;
    ok(b.orgs.every((o) => o.target === resolveOrgParameter(pv, o.key).value), `监控 ${run.id}：各机构目标为分机构下达值`, b.orgs.map((o) => [o.key, o.target]));
    ok(b.orgs.reduce((a, o) => a + o.target, 0) === b.e.target && b.orgs.reduce((a, o) => a + o.actual, 0) === b.e.actual, '监控：机构目标、达成合计等于方案合计');
    ok(JSON.stringify(boardOf(w.lc, run, rt, TODAY).orgs) === JSON.stringify(b.orgs), '监控：机构达成确定性');
  }
}
