import { buildSeed } from '@/mock/lifecycle';
import { USERS } from '@/mock/users';
import { BizError } from '@/utils/engine';
import * as L from '@/utils/indicatorLib';
import { caliberKey, ensureVariant, sameCaliber } from '@/utils/fixedRules';
import { checkScheme } from '@/utils/checks';
const w = buildSeed();
const at = (uid: string, now = '2026-11-30 10:00') => ({ w, user: USERS.find((u) => u.id === uid)!, now });
const ok = (c: boolean, n: string, x = '') => console.log(c ? 'PASS' : 'FAIL', n, x);
const fails = (fn: () => void) => { try { fn(); return ''; } catch (e) { if (e instanceof BizError) return e.message; throw e; } };
const lib = () => w.lc.indicators;
const ci = (n: string) => lib().find((x) => x.name === n)!;
const u = (id: string) => USERS.find((x) => x.id === id)!;

// 可见范围
ok(!L.visibleTo(ci('个险有效FYC（剔除自保互保）'), u('u-hb-1')) && L.visibleTo(ci('个险有效FYC（剔除自保互保）'), u('u-hq-2')), '复核中的总部指标：机构不可见，总部可见');
ok(!L.visibleTo(ci('有效件数（剔除自保互保）'), u('u-hb-2')) && L.visibleTo(ci('有效件数（剔除自保互保）'), u('u-hb-1')), '我的指标仅本人可见');
ok(!lib().filter((x) => x.level === 'org' && x.orgId === 'ZJ').some((x) => L.visibleTo(x, u('u-hb-1'))), '其他机构的本机构指标不可见');
// 权限
ok(!!fails(() => L.saveIndicator(at('u-hb-3'), { name: 'x', level: 'mine', def: ci('个险有效FYC').def })), '财务岗不能构建指标');
ok(!!fails(() => L.saveIndicator(at('u-hb-1'), { name: 'x2', level: 'hq', def: ci('个险有效FYC').def })), '机构人员不能建立总部下发指标');
ok(!!fails(() => L.saveIndicator(at('u-hb-1'), { id: ci('个险有效FYC').id, name: '个险有效FYC', level: 'hq', def: ci('个险有效FYC').def })), '机构人员不能修改总部下发指标');
ok(!!fails(() => L.reviewIndicator(at('u-hq-1'), ci('个险有效FYC（剔除自保互保）').id, true)), '提交人不能复核本人提交的指标');
ok(!!fails(() => L.reviewIndicator(at('u-hq-2'), ci('个险有效FYC（剔除自保互保）').id, false)), '退回须填写原因');
ok(!!fails(() => L.saveIndicator(at('u-hb-1'), { name: '个险有效FYC', level: 'org', def: ci('个险有效FYC').def })), '同名拦截');
// 机构自建：直接启用；修改生成新版本；方案锁定版本
const s = w.schemes.find((x) => x.id === 'S-HB-47')!;
const base = ci('个险有效件数');
const id = L.saveIndicator(at('u-hb-1'), { name: '测试件数', level: 'org', def: { ...base.def, filters: [...base.def.filters, { id: 'q1', field: { kind: 'dimension', dimensionId: 'D04-14' }, op: 'isTrue' }] } });
const mine = () => lib().find((x) => x.id === id)!;
ok(mine().status === 'active' && mine().version === 1, '机构自建指标保存即启用');
const mid = L.referIndicator(s, mine(), lib());
ok(s.measures.find((m) => m.id === mid)?.ref?.version === 1 && L.referIndicator(s, mine(), lib()) === mid, '引用登记到方案；重复引用不重复登记');
const v2 = ensureVariant(s, mid, { newScope: { relation: 'team' }, period: null });
ok(v2 !== mid && s.measures.find((m) => m.id === v2)?.ref?.id === id && caliberKey(s.measures.find((m) => m.id === v2)!) === caliberKey(s.measures.find((m) => m.id === mid)!), '另一种取值方式沿用同一指标引用与口径');
const k1 = caliberKey(s.measures.find((m) => m.id === mid)!);
L.saveIndicator(at('u-hb-1'), { id, name: '测试件数', level: 'org', def: { ...mine().def, filters: [...mine().def.filters, { id: 'q1b', field: { kind: 'dimension', dimensionId: 'D04-15' }, op: 'isTrue' }] }, note: '增加剔除互保件' });
ok(mine().version === 2 && mine().history.length === 1 && mine().status === 'active', '修改口径生成 v2，保留 v1 记录');
ok(caliberKey(s.measures.find((m) => m.id === mid)!) === k1 && L.refState(lib(), s.measures.find((m) => m.id === mid)!).newer, '已引用方案仍按 v1 口径，并提示有新版本');
L.refreshRef(s, mine(), lib());
ok(sameCaliber(s, s.measures.find((m) => m.id === mid)!).length >= 1 && [mid, v2].every((x) => s.measures.find((m) => m.id === x)?.ref?.version === 2) && caliberKey(s.measures.find((m) => m.id === mid)!) !== k1, '更新到 v2：该指标的各取值一并更新');
ok(s.measures.find((m) => m.id === v2)!.scopeId === 'team', '更新版本后取值方式保持');
// 更换指标
L.replaceRef(s, mid, ci('个险有效件数'), lib());
ok([mid, v2].every((x) => s.measures.find((m) => m.id === x)?.ref?.name === '个险有效件数'), '更换指标：各取值一并更换，取值方式不变', JSON.stringify(s.measures.filter((m) => [mid, v2].includes(m.id)).map((m) => [m.ref?.name, m.scope])));
ok((() => { try { checkScheme(s); return true; } catch { return false; } })(), '更换后方案检查正常');
// 停用与删除
ok(!!fails(() => L.removeIndicator(at('u-hq-1'), ci('个险有效FYC').id)), '已被方案引用的指标不能删除');
L.toggleIndicator(at('u-hb-1'), id, false);
ok(!L.usableBy(mine(), u('u-hb-1')), '停用后不可新引用');
L.removeIndicator(at('u-hb-1'), id);
ok(!lib().some((x) => x.id === id), '未被引用的指标可删除');
// 总部修订：须重新复核；复核期间不可新增引用，已引用的不受影响
const hq = ci('个险有效FYC');
const used = w.schemes.flatMap((x) => x.measures).filter((m) => m.ref?.id === hq.id);
const keys = used.map((m) => caliberKey(m));
L.saveIndicator(at('u-hq-1'), { id: hq.id, name: hq.name, level: 'hq', def: { ...hq.def, filters: [...hq.def.filters, { id: 'q2', field: { kind: 'dimension', dimensionId: 'D04-13' }, op: 'isTrue' }] }, note: '增加剔除当月退保' });
ok(hq.status === 'draft' && hq.version === 2 && !L.usableBy(hq, u('u-hb-1')), '总部修订后回到草稿，复核通过前不可新增引用');
ok(used.length > 0 && used.every((m, i) => caliberKey(m) === keys[i]), `已引用的 ${used.length} 处口径不变`);
L.submitIndicator(at('u-hq-1'), hq.id);
L.reviewIndicator(at('u-hq-2'), hq.id, true);
ok(hq.status === 'active' && L.usableBy(hq, u('u-hb-1')) && w.lc.notices.some((n) => n.to === 'u-hq-1' && n.text.includes('已复核通过')), '复核通过后下发并通知提交人');
// 查重
const dupMsg = fails(() => L.saveIndicator(at('u-hb-1'), { name: '湖北有效FYC', level: 'org', def: hq.def }));
ok(dupMsg.includes('已有口径相同的指标') && dupMsg.includes(hq.name), '口径与总部下发指标相同：不允许另建（仅名称不同）', dupMsg);
const shuffled = { ...hq.def, filters: [...hq.def.filters].reverse().map((f, i) => ({ ...f, id: `z${i}` })) };
ok(!!fails(() => L.saveIndicator(at('u-hb-1'), { name: '湖北有效FYC2', level: 'mine', def: shuffled })), '筛选项顺序不同仍判为相同口径');
ok(fails(() => L.saveIndicator(at('u-hb-1'), { name: '纯FYC', level: 'org', def: { ...hq.def, filters: [], conversions: undefined, source: { indicatorId: hq.def.source.indicatorId, slices: {} } } })).includes('基础指标'), '未加任何限定：提示直接引用基础指标');
const adj = { ...hq.def, filters: [...hq.def.filters, { id: 'q9', field: { kind: 'dimension' as const, dimensionId: 'D04-15' }, op: 'isTrue' as const }] };
const cid = L.saveIndicator(at('u-hb-1'), { name: '湖北有效FYC', level: 'mine', def: adj, copiedFrom: { id: hq.id, name: hq.name, version: hq.version } });
ok(lib().find((x) => x.id === cid)?.copiedFrom?.version === 2, '复制并调整口径后可保存，记录来源');
ok(L.checkDuplicate(w.lc, u('u-hb-1'), { def: adj, level: 'org' }).widen.length === 1 && !L.isDuplicate(L.checkDuplicate(w.lc, u('u-hb-1'), { def: adj, level: 'org' })), '已有“我的”同口径指标：可建立为本机构指标（扩大可用范围）');
ok(!!fails(() => L.saveIndicator(at('u-hb-1'), { name: '湖北有效FYC3', level: 'mine', def: adj })), '同级重复不允许');
ok(L.checkDuplicate(w.lc, u('u-hb-2'), { def: adj, level: 'mine' }).block.length === 0, '他人的个人指标不参与查重、不泄露');
L.toggleIndicator(at('u-hb-1'), cid, false);
ok(fails(() => L.saveIndicator(at('u-hb-1'), { name: '湖北有效FYC4', level: 'mine', def: adj })).includes('已停用'), '同口径指标已停用：提示启用原指标');
const other = lib().find((x) => x.level === 'org' && x.orgId === 'HB' && x.id !== cid && x.status === 'active')!;
ok(!!fails(() => L.saveIndicator(at('u-hb-1'), { id: other.id, name: other.name, level: other.level, def: hq.def })), '修改已有指标使其与另一指标同口径：不允许');
ok(!fails(() => L.saveIndicator(at('u-hb-1'), { id: other.id, name: other.name, level: other.level, def: other.def, desc: '补充说明', paramRefs: other.paramRefs })), '只改说明不触发查重');
// 总部下发与机构指标同口径：机构指标提示改用
const hbOnly = lib().find((x) => x.level === 'org' && x.orgId === 'HB' && x.status === 'active' && !x.paramRefs)!;
const hid = L.saveIndicator(at('u-hq-1'), { name: `${hbOnly.name}（全辖）`, level: 'hq', def: hbOnly.def });
L.submitIndicator(at('u-hq-1'), hid); L.reviewIndicator(at('u-hq-2'), hid, true);
ok(L.hqTwinOf(lib(), hbOnly)?.id === hid, '总部下发同口径指标后，机构指标提示改用总部指标');
// 基础指标直接引用
const b1 = L.referBase(s, 'IDX-01'); const b2 = L.referBase(s, 'IDX-01');
ok(b1 === b2 && !s.measures.find((m) => m.id === b1)!.ref, '直接引用基础指标：不重复登记');
// 新指标库：指标维度与适用渠道
import { indicators as IND_LIB, indicatorDimensions as DIMS } from '@/mock/library';
import { fitsUse } from '@/utils/indicatorLib';
// 指标库 v2 导入后：上一版 64 个基础指标保留并停用，其指标维度（14 项）仅供回显；现行为 70 个基础本体、55 个过滤维度（详见 tests/indicator-lib-v2.ts）
import { legacyIndicatorDimensions as OLD_DIMS } from '@/mock/library';
ok(IND_LIB.filter((i) => i.retired).length === 64 && OLD_DIMS.length === 14 && IND_LIB.filter((i) => !i.retired).length === 70 && DIMS.length === 55, '上一版基础指标 64 个（已停用）、指标维度 14 项保留；现行基础本体 70 个、过滤维度 55 项');
ok(['IDX-65', 'IDX-66'].every((id) => { const i = IND_LIB.find((x) => x.id === id)!; return i.category === '人力类' && i.slices.map((x) => x.dimension).join(',') === '职级,团队,绩优／荣誉／聘才身份'; }), '达标人力、出勤率归入人力类并带出人力类维度');
const dimNames = (id: string) => IND_LIB.find((i) => i.id === id)!.slices.map((x) => x.dimension).join(',');
ok(dimNames('IDX-01') === '产品,险种,险种类型,主附险,保障期限,缴费年期,新单／续期／复效' && dimNames('IDX-13') === '职级,团队,绩优／荣誉／聘才身份' && dimNames('IDX-34').endsWith('继续率') && dimNames('IDX-31') === '客户／准客户', '各类别指标维度按 03 带出', `${dimNames('IDX-01')} | ${dimNames('IDX-13')} | ${dimNames('IDX-34')}`);
ok(IND_LIB.every((i) => i.slices.every((x) => x.values.length > 0 && !x.values.some((v) => v === '/' || v.startsWith('全部')))), '维度取值不含占位项');
const mk = (slices: Record<string, string>, extra: object = {}) => ({ name: `维度测试${Math.random()}`, level: 'mine' as const, def: { ...L.blankDef(), source: { indicatorId: 'IDX-09', slices }, aggregate: 'countDistinct' as const, unitLabel: '人' }, ...extra });
const d1 = L.saveIndicator(at('u-hb-1'), mk({ '绩优／荣誉／聘才身份': '万C、双鑫' }, { channel: '个险' }));
ok(lib().find((x) => x.id === d1)?.channel === '个险', '适用渠道随指标保存');
ok(!!fails(() => L.saveIndicator(at('u-hb-1'), mk({ '绩优／荣誉／聘才身份': '双鑫、万C' }, { channel: '银代' }))), '多选维度取值不分先后、适用渠道不同：仍判定为同口径，不允许重复建立');
ok(!fails(() => L.saveIndicator(at('u-hb-1'), mk({ '绩优／荣誉／聘才身份': '双鑫' }))), '维度取值不同：可以建立');
ok(fitsUse('IDX-01', 'target') && fitsUse('IDX-10', 'target') && !fitsUse('IDX-34', 'target') && !fitsUse('IDX-30', 'target'), '方案目标只列可汇总指标');
