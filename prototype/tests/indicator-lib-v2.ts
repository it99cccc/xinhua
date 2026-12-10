/**
 * 指标库 v2（常用指标 198、基础本体 70、过滤维度 55、参数 60、阈值档位 64）导入后的回归：
 *   引用闭合；上一版基础指标停用且不可新选；按方案渠道与机构筛选常用指标；
 *   选入方案后的预设维度与默认门槛；简单比率生成复合指标；已有方案（引用旧编码）口径回显不变。
 * 运行：npx esbuild tests/indicator-lib-v2.ts --bundle --platform=node --format=esm --outfile=/tmp/_t.mjs --alias:@=./src --loader:.csv=text && node /tmp/_t.mjs
 */
import { buildSeed } from '@/mock/lifecycle';
import { USERS } from '@/mock/users';
import { BizError } from '@/utils/engine';
import * as L from '@/utils/indicatorLib';
import {
  activeIndicators, commonById, commonIndicators, dimensions, indicatorCategories, indicatorDimensions, indicators, legacyIndicatorDimensions, legacyMap, libParams, libTiers, paramsOfSource, thresholdParams, v2CategoryDims,
} from '@/mock/library';
import { analyzeFormula, COMPOSITE_ID } from '@/utils/compositeFormula';
import { caliberKey } from '@/utils/fixedRules';
import { checkScheme } from '@/utils/checks';
import { measureName } from '@/utils/describe';
import type { Scheme } from '@/types/scheme';

let failed = 0;
const ok = (c: boolean, n: string, x: unknown = '') => { if (!c) failed++; console.log(c ? 'PASS' : 'FAIL', n, c ? '' : typeof x === 'string' ? x : JSON.stringify(x)); };
const fails = (fn: () => void) => { try { fn(); return ''; } catch (e) { if (e instanceof BizError) return e.message; throw e; } };
const w = buildSeed();
const u = (id: string) => USERS.find((x) => x.id === id)!;
const at = (uid: string) => ({ w, user: u(uid), now: '2026-11-30 10:00' });
const C = (id: string) => commonById(id)!;

/* ---------- 一、条数与引用闭合 ---------- */
ok(commonIndicators.length === 198 && activeIndicators.length === 70 && indicatorDimensions.length === 55 && libParams.length === 60 && libTiers.length === 64 && indicatorCategories.length === 11,
  '常用指标 198、基础本体 70、过滤维度 55、参数 60、阈值档位 64、指标分类 11', [commonIndicators.length, activeIndicators.length, indicatorDimensions.length, libParams.length, libTiers.length, indicatorCategories.length]);
ok(commonIndicators.filter((c) => c.objectType === '本体').length === 132 && commonIndicators.filter((c) => c.objectType === '组合').length === 66, '对象类型：本体 132、组合 66');
const ontIds = new Set(activeIndicators.map((i) => i.id)); const dimCodes = new Set(indicatorDimensions.map((d) => d.code)); const paramIds = new Set(libParams.map((p) => p.id)); const tierIds = new Set(libTiers.map((t) => t.id)); const commonIds = new Set(commonIndicators.map((c) => c.id));
ok(commonIndicators.every((c) => c.objects.length > 0 && c.objects.every((o) => ontIds.has(o))), '引用闭合：对象编码均在基础本体中');
ok(commonIndicators.every((c) => c.params.every((p) => paramIds.has(p)) && c.tiers.every((t) => tierIds.has(t)) && c.bound.every((b) => dimCodes.has(b.code))), '引用闭合：参数、阈值档位、过滤维度编码均已登记');
ok(libTiers.every((t) => paramIds.has(t.param) && t.indicators.every((i) => commonIds.has(i))), '引用闭合：档位的参数与关联指标均存在');
ok(new Set([...commonIds, ...ontIds]).size === 268 && new Set(indicators.map((i) => i.id)).size === indicators.length, '编码不重复');
ok(activeIndicators.every((i) => i.usedBy!.length > 0 && i.usedBy!.every((c) => commonIds.has(c))), '每个基础本体都有引用它的常用指标');
ok(activeIndicators.filter((i) => i.parts).length === 70 && !!activeIndicators.find((i) => i.id === 'B-PR-02')!.parts!.anchor.includes('承保月'), '基础本体定义均拆为统计对象、算什么量、时间锚点、范围四段');

/* ---------- 二、过滤维度按指标分类带出 ---------- */
const slicesOf = (id: string) => indicators.find((i) => i.id === id)!.slices.map((x) => x.code!);
ok(Object.keys(v2CategoryDims).length === 12 && v2CategoryDims['全类别'].length === 7, '维度库：11 个指标分类 + 全类别');
ok(['P-06', 'P-01', 'P-02', 'P-03', 'P-04', 'P-05', 'P-07', 'P-16', 'P-24', 'P-27'].every((c) => slicesOf('B-PR-02').includes(c)), '保费类本体带出保费类维度与全类别的渠道、业务来源', slicesOf('B-PR-02'));
ok(activeIndicators.every((i) => !i.slices.some((x) => /^Q-0[3-7]$|^R-0/.test(x.code!))), '统计对象、统计期间、机构范围类口径维度不作为可选过滤维度（由方案的统计范围、统计期间、适用机构设置）');
ok(activeIndicators.every((i) => i.slices.every((x) => x.values.length > 0 && !x.values.some((v) => v.startsWith('全部') || v === '不限' || v === '全国'))), '维度取值不含“全部××”等占位项');
ok(slicesOf('B-PR-01').includes('Q-02') && slicesOf('B-HR-01').includes('O-17'), '常用指标实际绑定、但不在本类维度集中的维度照实际带出（F-06 的继续率期间）');
ok(indicatorDimensions.filter((d) => !d.values.length).map((d) => d.code).sort().join() === 'P-08,P-17,P-18,P-19,P-20,P-21,R-03,R-04,R-05', '数值、代码集类维度无枚举值', indicatorDimensions.filter((d) => !d.values.length).map((d) => d.code));
const dimOpts = (id: string) => (dimensions.find((d) => d.id === id)!.options ?? []).map((o) => o.value);
ok(dimOpts('D04-30').includes('非趸交') && dimOpts('D05-04').includes('客户经理一级') && dimOpts('D04-10').includes('续保') && !dimOpts('D04-06').some((v) => v.startsWith('全部') || v.startsWith('≠')), '含义相同的筛选项取值对齐到新枚举值');
ok(legacyIndicatorDimensions.some((d) => d.code === 'R-04b') && legacyIndicatorDimensions.some((d) => d.code === 'X-01'), '上一版维度码 R-04b、X-01 保留，仅供旧数据回显');

/* ---------- 三、上一版基础指标停用 ---------- */
const retired = indicators.filter((i) => i.retired);
ok(retired.length === 64 && retired.every((i) => i.id.startsWith('IDX-')) && activeIndicators.every((i) => i.id.startsWith('B-')), '上一版 64 个基础指标全部停用，现行基础指标为 B- 编码的本体');
ok(dimNamesEq('IDX-01', '产品,险种,险种类型,主附险,保障期限,缴费年期,新单／续期／复效') && dimNamesEq('IDX-13', '职级,团队,绩优／荣誉／聘才身份'), '已停用指标的维度保持原样');
function dimNamesEq(id: string, text: string) { return indicators.find((i) => i.id === id)!.slices.map((x) => x.dimension).join(',') === text; }
ok(!L.formulaCandidates(w.lc.indicators, u('u-hb-1')).some((r) => r.id.startsWith('IDX-')), '公式可引用的基础指标不含已停用项');
const noMatch = Object.entries(legacyMap).filter(([, v]) => !v.to).map(([k]) => k);
ok(Object.keys(legacyMap).length === 64 && noMatch.join() === 'IDX-02,IDX-03,IDX-21,IDX-36,IDX-37,IDX-38,IDX-40,IDX-47,IDX-65' && Object.values(legacyMap).every((v) => !v.to || commonIds.has(v.to) || ontIds.has(v.to)), '旧指标与新库的对应表：9 个无对应项单列', noMatch);

/* ---------- 四、按渠道与机构筛选 ---------- */
const forScheme = (orgId: string, channel: string) => L.commonForScheme(commonIndicators, { orgId, channel });
const hbGx = forScheme('HB-01', '个险'); const ids = (l: typeof hbGx) => new Set(l.map((c) => c.id));
ok(C('B-05').orgScope === '上海分公司' && !ids(hbGx).has('B-05') && ids(forScheme('BR-02', '个险')).size > 0, '湖北个险方案看不到上海分公司专属的常用指标（B-05 岗前班结训）');
ok(C('B-76').orgs.includes('湖北分公司') && ids(hbGx).has('B-76') && ids(hbGx).has('B-74') && ids(hbGx).has('H-20'), '湖北个险方案看得到湖北分公司的常用指标（B-76、B-74、H-20）');
ok(C('B-34').orgScope === '总公司' && !ids(hbGx).has('B-34') && !ids(hbGx).has('E-04') && ids(forScheme('HQ', '个险')).has('B-34') && ids(forScheme('HQ', '个险')).has('E-04'), '总公司专属的只有总公司方案可见');
ok(!ids(forScheme('HQ', '个险')).has('B-76') && !ids(forScheme('HQ', '个险')).has('B-05'), '分公司自定口径的常用指标不在总公司方案中列出');
ok(hbGx.every((c) => c.channels.includes('个险') && (c.orgScope === '全国' || c.orgs.includes('湖北分公司'))) && !ids(hbGx).has('A-33') && !ids(hbGx).has('H-07'), '渠道范围不含本方案渠道的不列出（团险、银代专属）');
ok(ids(forScheme('HB', '银代')).has('H-07') && ids(forScheme('HB', '财富')).has('H-07') && ids(forScheme('HB', '团险')).has('A-33') && L.libChannelOf('财富') === '银代' && L.libChannelOf('通用') === null, '渠道对应：银保即银代、财富并入银代；通用方案不按渠道筛选');
ok(forScheme('HB', '通用').length === L.commonForScheme(commonIndicators, { orgId: 'HB' }).length && forScheme('HB', '通用').length > hbGx.length, '通用方案列出各渠道的常用指标');
ok(L.commonVisibleTo(commonIndicators, u('u-hq-1')).length === 198 && L.commonVisibleTo(commonIndicators, u('u-hb-1')).every((c) => c.orgScope === '全国' || c.orgs.includes('湖北分公司')) && L.commonVisibleTo(commonIndicators, u('u-hb-1')).length < 198, '常用指标页：总公司人员看全部，机构人员看全国通用与本分公司的');
ok(hbGx.filter((c) => L.commonMatches(c, '鑫人力')).some((c) => c.id === 'B-01') && hbGx.filter((c) => L.commonMatches(c, '期交')).some((c) => c.id === 'A-01') && hbGx.filter((c) => L.commonMatches(c, 'b-01')).length === 1, '按别称关键词、编码查找');

/* ---------- 五、选入方案 ---------- */
const draft = (): Scheme => { const s = structuredClone(w.schemes.find((x) => x.id === 'S-HB-47')!); s.basic.channel = '个险'; return s; };
const pick = (x: Scheme, id: string) => { const mid = L.referCommon(x, id); return x.measures.find((m) => m.id === mid)!; };
let s = draft();
const before = s.measures.length;
// 本体类：引用本体 + 预设维度 + 名称用常用指标名
const a01 = pick(s, 'A-01');
ok(a01.source.indicatorId === 'B-PR-02' && a01.source.common?.id === 'A-01' && a01.source.slices['新单／续期／复效'] === '新单' && a01.source.slices['缴费年期'] === '非趸交' && !a01.ref, '首年期交保费：引用本体 B-PR-02，预设 新单、非趸交', a01.source);
ok(measureName(a01, s.measures) === '首年期交保费' && a01.unitLabel === '元' && a01.aggregate === 'sum', '名称用常用指标名', measureName(a01, s.measures));
ok(L.referCommon(s, 'A-01') === a01.id && s.measures.length === before + 1, '重复引用同一常用指标不重复登记');
ok(L.defLines(L.defOfMeasure(a01)).some((x) => x.label === '常用指标' && x.text.includes('A-01')) && L.defLines(L.defOfMeasure(a01)).some((x) => x.label === '过滤维度' && x.text.includes('缴费年期：非趸交')), '口径全文列出常用指标、基础指标与过滤维度');
// 默认门槛：06 档位
const b01 = pick(s, 'B-01');
ok(b01.source.indicatorId === 'B-HR-01' && b01.source.slices['人力达成状态'] === '绩优' && b01.source.params?.P004 === 3000, '绩优人力：预设 人力达成状态=绩优，默认门槛 FYC≥3000（P004-01）', b01.source);
ok(measureName(b01, s.measures).startsWith('绩优人力（') && measureName(b01, s.measures).includes('3,000'), '计数类指标的门槛写入名称', measureName(b01, s.measures));
ok(paramsOfSource(b01.source)!.length === 1 && paramsOfSource(b01.source)![0].unit === '元/月', '门槛项按已写入的参数键回显');
// 按渠道分档：个险 3500、收展 800
const b36 = pick(s, 'B-36');
const sz = draft(); sz.basic.channel = '收展'; const b36z = pick(sz, 'B-36');
ok(b36.source.params?.P005 === 3500 && b36z.source.params?.P005 === 800 && b36.source.slices['人力达成状态'] === '合格' && b36.source.slices['渠道'] === '个险、收展', '合格人力：按方案渠道取档（个险 3,500、收展 800）', [b36.source, b36z.source.params]);
ok(C('B-36').notes.some((n) => n.name === '统计期间口径' && n.value === '自然月') && !('统计期间口径' in b36.source.slices), '统计期间口径不作为预设带入（由方案的统计期间设置）');
// 多档：按阶段
const b04 = thresholdParams(C('B-04'), '个险');
ok(b04.length === 3 && b04.map((p) => p.defaultValue).join() === '15,20,25', '拜访量：按阶段的三档门槛分别带出', b04);
// 方案给定：无默认值，检查提示填写
const a11 = pick(s, 'A-11');
ok(a11.source.params?.P001 === null && thresholdParams(C('A-11'))[0].label === '单件主险首年期交门槛', '大单件数：门槛由方案给定，带入时留空');
// 调整预设维度与门槛
ok(L.adjustCommon(s, b01.id, { params: { P004: 5000 }, slices: { 职级: 'A103（正式营销员）' } }) && b01.source.params?.P004 === 5000 && b01.source.slices['职级'] === 'A103（正式营销员）', '方案内可调整预设维度与门槛');
ok(measureName(b01, s.measures).includes('A103') && measureName(b01, s.measures).includes('5,000'), '调整后的取值体现在名称中', measureName(b01, s.measures));
ok(L.referCommon(s, 'B-01') !== b01.id, '调整后再次引用原常用指标：登记为另一口径');
ok(L.adjustCommon(s, b01.id, { slices: { 职级: '' } }) && !('职级' in b01.source.slices), '清空取值即恢复不限');
// 更换
const m0 = s.measures[0];
ok(L.replaceWithCommon(s, a11.id, 'E-01') && a11.source.common?.id === 'E-01' && a11.source.indicatorId === 'B-CS-01' && !a11.source.params, '更换为另一常用指标');
ok(!!m0, '原有指标不受影响');
// 简单比率 → 复合指标
const ratios = commonIndicators.filter((c) => c.mode === 'ratio');
ok(ratios.length === 12 && ratios.map((c) => c.id).join() === 'A-22,A-23,A-29,B-03,B-77,C-02,C-04,C-05,C-06,C-07,H-09,I-04', '简单比率 12 条', ratios.map((c) => c.id));
const resolver = L.formulaResolver(w.lc.indicators, undefined, L.formulaCandidates(w.lc.indicators, u('u-hb-1')));
const configured = commonIndicators.filter(c => c.formula);
ok(configured.filter(c => c.mode === 'formula').length === 4, '4 条页面试配公式可直接引用');
const bad = configured.filter((c) => { const a = analyzeFormula(c.formula!.text, resolver); return !a.ok || a.unit !== c.unit || a.refs.some((r) => c.formula!.refs[r.name] !== r.id); });
ok(!bad.length, '简单比率的公式均可解析，单位与指标库一致，组成指标对应到本体', bad.map((c) => [c.id, c.formula!.text, analyzeFormula(c.formula!.text, resolver).unit, c.unit]));
const b03 = pick(s, 'B-03');
ok(b03.source.indicatorId === COMPOSITE_ID && b03.source.formula === '[出勤人天] ÷ [应出勤人天]' && b03.source.formulaRefs?.['出勤人天'] === 'B-HD-07' && b03.unitLabel === '%' && b03.source.params?.['P056-01'] === 60 && b03.source.params?.['P056-02'] === 40, '出勤率：生成复合指标公式，带出新人 60%、非新人 40% 两档门槛', b03.source);
ok(measureName(b03, s.measures) === '出勤率（含早会/活动打卡）' && b03.dataStatus === 'import', '复合指标名称用常用指标名；组成本体需导入数据的，指标为需导入数据', [measureName(b03, s.measures), b03.dataStatus]);
ok(L.defLines(L.defOfMeasure(b03)).some((x) => x.label === '计算公式') && L.defLines(L.defOfMeasure(b03)).some((x) => x.label === '组合定义'), '复合指标口径全文含计算公式与组合定义');
// 写法复杂的组合：只收录业务定义，不能直接引用；在指标中心配置计算公式后另存为自定义指标再引用
const complex = commonIndicators.filter((c) => c.mode === 'complex');
ok(complex.length === 50 && complex.every((c) => !!c.combo && !c.formula), '写法尚待配置的组合 50 条：不生成公式');
const nBefore = s.measures.length;
ok(L.referCommon(s, 'A-35') === '' && s.measures.length === nBefore, '任务达成率：未配置计算公式，不能直接引用到方案');
ok(!L.replaceWithCommon(s, a01.id, 'A-35') && a01.source.common?.id === 'A-01', '也不能更换为未配置公式的组合指标');
const pendingDef = L.commonDef(C('A-35'), '个险');
ok(pendingDef.source.indicatorId === COMPOSITE_ID && !pendingDef.source.formula && pendingDef.source.common?.id === 'A-35', '配置公式时：带出空白复合指标并保留来源常用指标', pendingDef.source);
// 口径签名：同一本体、不同常用指标不合并
const c05 = pick(s, 'C-05'); const c06 = pick(s, 'C-06');
ok(c05.id !== c06.id && caliberKey(c05) !== caliberKey(c06), '公式相同的两个常用指标（直佣率、首佣率）分别登记');
const d04 = pick(s, 'D-04'); const bare = L.referBase(s, 'B-PN-01');
ok(d04.id !== bare && measureName(d04, s.measures) === '客户数量' && !L.isBareDef(L.defOfMeasure(d04)), '未绑定维度的常用指标与直接引用本体分别登记');
// 检查：带入后不因新指标产生“请选择指标”；方案给定的门槛提示填写
const a11b = pick(s, 'A-11');
s.rewards[0].standard = structuredClone(s.rewards[0].standard);
const issues = checkScheme(s).filter((i) => i.path?.startsWith('measures.'));
ok(!issues.some((i) => i.text.includes('请选择指标')), '检查：引用常用指标的方案指标不报“请选择指标”');
ok(a11b.source.params?.P001 === null, '方案给定的门槛留空待填');
// 可直接引用的 148 条（本体 132、简单比率 12）均可带入
const all = draft(); all.basic.channel = '通用';
const usable = commonIndicators.filter((c) => c.mode !== 'complex');
const broken = usable.filter((c) => { const id = L.referCommon(all, c.id); const m = all.measures.find((x) => x.id === id); return !m || !m.source.indicatorId || (m.source.indicatorId !== COMPOSITE_ID && !ontIds.has(m.source.indicatorId)) || measureName(m, all.measures).split('（')[0].split('·')[0] !== c.name.split('（')[0] || Object.keys(m.source.slices).some((k) => !indicators.find((i) => i.id === m.source.indicatorId)!.slices.some((x) => x.dimension === k)); });
ok(usable.length === 148 && !broken.length, '148 条可直接引用的常用指标均可带入方案：对象在本体中、预设维度都在该本体的过滤维度内、名称为常用指标名', broken.map((c) => c.id));
ok(all.measures.filter((m) => m.source.common).length === 148, '148 条各登记为独立口径', all.measures.filter((m) => m.source.common).length);

/* ---------- 六、自定义指标：基于常用指标调整 ---------- */
const def = L.commonDef(C('B-01'), '个险');
ok(L.sameAsCommon(def) && L.checkDuplicate(w.lc, u('u-hb-1'), { def, level: 'mine' }).base, '未调整：与常用指标本身相同，不建立自定义指标');
ok(!!fails(() => L.saveIndicator(at('u-hb-1'), { name: '绩优人力（照搬）', level: 'mine', def })), '未调整不能保存');
const tuned = { ...def, source: { ...def.source, params: { P004: 5000 } } };
const ciId = L.saveIndicator(at('u-hb-1'), { name: '绩优人力（FYC满5000元）', level: 'mine', def: tuned });
const ci = w.lc.indicators.find((x) => x.id === ciId)!;
ok(ci.status === 'active' && ci.def.source.common?.id === 'B-01' && ci.def.source.indicatorId === 'B-HR-01', '调整门槛后可另存为自定义指标，保留来源常用指标');
const s2 = draft(); const viaCiId = L.referIndicator(s2, ci, w.lc.indicators); const viaCi = s2.measures.find((m) => m.id === viaCiId)!;
ok(viaCi.ref?.id === ciId && measureName(viaCi, s2.measures) === '绩优人力（FYC满5000元）' && viaCi.source.params?.P004 === 5000, '方案引用该自定义指标：名称取自定义指标名');
ok(!!fails(() => L.saveIndicator(at('u-hb-1'), { name: '基于旧指标', level: 'mine', def: { ...L.blankDef(), source: { indicatorId: 'B-PR-02', slices: {} }, unitLabel: '元' } })), '基础本体不加限定不能另存');

/* ---------- 七、已有方案（引用旧编码）回显不变 ---------- */
const seedIds = new Set(w.schemes.flatMap((x) => x.measures.map((m) => m.source.indicatorId)));
ok([...seedIds].every((id) => id.startsWith('IDX-') || id === COMPOSITE_ID) && !w.schemes.some((x) => x.measures.some((m) => m.source.common)), '已有方案继续引用旧编码，未做迁移', [...seedIds].filter((id) => !id.startsWith('IDX-')));
ok(w.lc.indicators.filter((x) => x.id !== ciId).every((x) => x.def.source.indicatorId.startsWith('IDX-') || x.def.source.indicatorId === COMPOSITE_ID), '已有自定义指标继续引用旧编码');
const hb01 = w.schemes.find((x) => x.id === 'S-HB-01')!; const nm = (id: string) => { const m = hb01.measures.find((x) => x.id === id)!; return [measureName(m, hb01.measures), L.defText(L.defOfMeasure(m), w.lc.indicators)]; };
ok(nm('FYP')[0] === '盛世荣耀庆典版三年交期交保费' && nm('FYP')[1] === '首年期交保费；指标维度：险种类型：分红险；缴费年期：3年交；保单筛选：险种 属于 盛世荣耀庆典版终身寿险(分红型)；须回访成功；剔除犹豫期撤单', '湖北开门红方案：期交保费口径文字不变', nm('FYP'));
ok(nm('ATT')[0] === '出勤率〔2026-01-01 至 2026-01-31〕' && nm('TGT')[1] === '首年期交保费；业绩归属日期：按承保日归属统计期间', '出勤率、方案目标口径文字不变', [nm('ATT'), nm('TGT')]);
const hb11 = w.schemes.find((x) => x.id === 'S-HB-11')!;
ok(hb11.measures.map((m) => measureName(m, hb11.measures)).slice(0, 3).join() === '出勤率,到场客户数,转正人力', '已停用指标在已有方案中名称照常显示');
ok(w.schemes.every((x) => !checkScheme(x).some((i) => /请选择指标|已停用/.test(i.text))), '已有方案的检查结果不因基础指标停用而变化');
const old = draft(); const viaOld = L.referBase(old, 'IDX-01');
ok(!!viaOld && measureName(old.measures.find((m) => m.id === viaOld)!, old.measures) === '首年期交保费', '程序内按旧编码引用仍可回显（界面不再提供选择）');

const archivedLib = structuredClone(w.lc.indicators);
const former = archivedLib.find(x => x.status === 'active' && x.def.source.indicatorId === 'IDX-01')!;
const derived = { ...structuredClone(ci), id: 'v2-dependent', name: '旧口径比例', def: { ...L.blankComposite(), source: {
  indicatorId: COMPOSITE_ID, slices: {}, formula: '[历史组成] ÷ 10', formulaRefs: { 历史组成: former.id }, formulaRefVersions: { 历史组成: former.version }
} } };
archivedLib.push(derived);
const oldDefs = JSON.stringify(archivedLib.map(x => [x.version, x.def, x.history]));
const stopped = L.retireLegacyDefinitions(archivedLib);
ok(stopped > 0 && former.status === 'disabled' && derived.status === 'disabled', '旧本体派生、自定义公式的间接依赖均停止新增引用');
ok(archivedLib.find(x => x.id === ciId)?.status === 'active' && L.retireLegacyDefinitions(archivedLib) === 0, '新版自建指标保留启用，重复装载不再迁移');
ok(JSON.stringify(archivedLib.map(x => [x.version, x.def, x.history])) === oldDefs, '停用仅改库条目状态，历史版本和定义保持原样');

console.log(failed ? `\n${failed} 项未通过` : '\n全部通过');
if (failed) process.exitCode = 1;
