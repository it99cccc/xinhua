/**
 * 指标中心（基础指标、筛选项）与基础配置（参数中心、方案分类与编码）的查询统计与维护动作：
 *   被引用情况（自定义指标、方案）、新增与调整申请、参数版本与有效期、预算科目对照的维护与审核、方案分类的对应关系。
 * 维护动作通过 store 的 run / useAct 调用，写入 lc.admin 并记操作日志。
 */
import type { AdminState, LibRequest, ParamVersion, SubjectChange, SubjectRow } from '@/types/admin';
import type { LCState, ParamItem, User } from '@/types/lifecycle';
import type { CustomIndicator, Indicator, Scheme } from '@/types/scheme';
import { seedAdmin } from '@/mock/adminDemo';
import { categories, defaultBudgetSubject, dimensions, flatOrgs, indicators, orgName } from '@/mock/library';
import { activeUsers } from './effectiveUsers';
import { USERS } from '@/mock/users';
import { BizError, type Ctx } from './engine';
import { hasPerm } from './guard';
import { addDays, branchOf, inOrg, outputMeta, overlap, rng } from './lc';

const fail: (m: string) => never = (m) => { throw new BizError(m); };
const SEED = seedAdmin();

/** 管理类记录：未保存过时取初始内容 */
export const adminOf = (lc: Pick<LCState, 'admin'>): AdminState => ({ ...SEED, ...(lc.admin ?? {}) });
/** 办理动作中取可写的管理类记录 */
export const ownAdmin = (c: Ctx): AdminState => (c.w.lc.admin = { ...structuredClone(SEED), ...(c.w.lc.admin ?? {}) });

/** 姓名显示 */
export const cleanName = (name: string) => name.replace('演示', '');
export const whoText = (u: User) => `${cleanName(u.name)}（${u.dept}）`;
export const userText = (id?: string) => { const u = USERS.find((x) => x.id === id); return u ? whoText(u) : id ?? '—'; };
export const writeLog = (c: Ctx, action: string, target: string) => { c.w.lc.logs.unshift({ time: c.now, user: whoText(c.user), action, target }); if (c.w.lc.logs.length > 400) c.w.lc.logs.length = 400; };

/* ---------- 基础指标：来源系统与更新频率 ---------- */
const ACTIVITY_IDS = ['IDX-16', 'IDX-17', 'IDX-26', 'IDX-27', 'IDX-28', 'IDX-29', 'IDX-30', 'IDX-32', 'IDX-33', 'IDX-44', 'IDX-47', 'IDX-50', 'IDX-55', 'IDX-66', 'IDX-20'];
/** 基础本体中来自考勤、参会、培训与活动记录的 */
const ACTIVITY_ONTOLOGIES = ['B-HR-07', 'B-HR-08', 'B-HR-09', 'B-HR-11', 'B-HR-15', 'B-OR-04'];
export interface SourceMeta { system: string; domain: string; freq: string }
export function indicatorSource(i: Pick<Indicator, 'id' | 'category'>): SourceMeta {
  if (ACTIVITY_IDS.includes(i.id) || i.category === '活动量类' || ACTIVITY_ONTOLOGIES.includes(i.id)) return { system: '业务数据来源系统', domain: '考勤与活动参与', freq: '每日（T+1）' };
  if (i.category === '客户类') return { system: '数据中台', domain: '客户与服务', freq: '每日（T+1）' };
  if (i.category === '费用类') return { system: '数据中台', domain: '费用与预算', freq: '每月' };
  if (i.category === '保单价值类') return { system: '数据中台', domain: '保单与业绩', freq: '每月' };
  if (i.category === '保费类' || i.category === '件数类') return { system: '数据中台', domain: '保单与业绩', freq: '每日（T+1）' };
  if (i.category === '佣金类') return { system: '数据中台', domain: '佣金与收入', freq: '每日（T+1）' };
  if (i.category === '继续率类' || i.category === '收费率类') return { system: '数据中台', domain: '继续率与收费率统计', freq: '每月' };
  if (i.category === '组织类') return { system: '数据中台', domain: '机构与团队架构', freq: '每日（T+1）' };
  return { system: '数据中台', domain: '人员与队伍', freq: '每日（T+1）' };
}
export const SOURCE_SYSTEMS = [...new Set(indicators.map((i) => indicatorSource(i).system))];

/* ---------- 被引用情况 ---------- */
export interface BaseUsage { customs: CustomIndicator[]; schemes: { scheme: Scheme; measures: number; viaCustom: number }[] }
/** 基础指标被哪些自定义指标、哪些方案使用（方案取当前用户数据范围内的） */
export function baseUsage(lib: CustomIndicator[], schemes: Scheme[]): Map<string, BaseUsage> {
  const out = new Map<string, BaseUsage>(indicators.map((i) => [i.id, { customs: [], schemes: [] }]));
  lib.forEach((ci) => out.get(ci.def.source.indicatorId)?.customs.push(ci));
  schemes.forEach((s) => {
    const n = new Map<string, { measures: number; viaCustom: number }>();
    s.measures.forEach((m) => { const x = n.get(m.source.indicatorId) ?? { measures: 0, viaCustom: 0 }; x.measures += 1; if (m.ref) x.viaCustom += 1; n.set(m.source.indicatorId, x); });
    n.forEach((x, id) => out.get(id)?.schemes.push({ scheme: s, ...x }));
  });
  return out;
}

function dimIdsIn(value: unknown, into = new Set<string>()): Set<string> {
  if (!value || typeof value !== 'object') return into;
  if (Array.isArray(value)) { value.forEach((x) => dimIdsIn(x, into)); return into; }
  const o = value as Record<string, unknown>;
  if (o.kind === 'dimension' && typeof o.dimensionId === 'string') into.add(o.dimensionId);
  Object.values(o).forEach((x) => dimIdsIn(x, into));
  return into;
}
export interface DimUsage { customs: CustomIndicator[]; schemes: Scheme[]; bases: Indicator[] }
/** 筛选项被哪些自定义指标、方案使用；同一取值字典还用于哪些基础指标的指标维度 */
export function dimUsage(lib: CustomIndicator[], schemes: Scheme[]): Map<string, DimUsage> {
  const out = new Map<string, DimUsage>(dimensions.map((d) => [d.id, { customs: [], schemes: [], bases: d.enumSource ? indicators.filter((i) => i.slices.some((s) => s.code === d.enumSource)) : [] }]));
  lib.forEach((ci) => dimIdsIn(ci.def).forEach((id) => out.get(id)?.customs.push(ci)));
  schemes.forEach((s) => dimIdsIn([s.participants, s.measures, s.rewards, s.policy]).forEach((id) => out.get(id)?.schemes.push(s)));
  return out;
}

/* ---------- 新增与调整申请 ---------- */
export const canHandleRequest = (lc: LCState, u: User) => hasPerm(lc, u, 'lib.manage');
export function submitRequest(c: Ctx, x: Pick<LibRequest, 'kind' | 'title' | 'reason' | 'targetId'>): string {
  if (!x.title.trim()) fail('请填写名称');
  if (x.reason.trim().length < 10) fail('请说明业务场景与现行做法，不少于 10 个字');
  const a = ownAdmin(c);
  if (a.requests.some((r) => r.status === '待处理' && r.kind === x.kind && r.title === x.title.trim() && r.targetId === x.targetId)) fail('已有相同内容的申请正在处理中');
  const ym = c.now.slice(0, 7).replace('-', '');
  const seq = a.requests.reduce((n, r) => Math.max(n, Number(r.no.slice(-4)) || 0), 0) + 1;
  const handlers = activeUsers(c.w.lc).filter(u => hasPerm(c.w.lc, u, 'lib.manage'));
  if (!handlers.length) fail('缺少在岗的标准库维护人员，请补齐维护岗位后再提交');
  const r: LibRequest = { id: `RQ-${seq}`, no: `SQ${ym}${String(seq).padStart(4, '0')}`, kind: x.kind, targetId: x.targetId, title: x.title.trim(), reason: x.reason.trim(), by: c.user.id, time: c.now, status: '待处理' };
  a.requests.unshift(r);
  writeLog(c, `提交${x.kind}申请`, `${r.no} ${r.title}`);
  handlers.forEach((u) => c.w.lc.notices.unshift({ id: `N${++c.w.lc.seq}`, time: c.now, to: u.id, text: `${x.kind}申请待处理：${r.title}`, link: x.kind.includes('筛选项') ? '/library/dimensions?requests=1' : '/library/indicators?requests=1' }));
  return r.id;
}
export function handleRequest(c: Ctx, id: string, result: '采纳' | '不采纳', reply: string) {
  if (!canHandleRequest(c.w.lc, c.user)) fail('仅标准库维护岗位可处理申请');
  const r = ownAdmin(c).requests.find((x) => x.id === id) ?? fail('申请不存在');
  if (r.status !== '待处理') fail('该申请已处理');
  if (!reply.trim()) fail('请填写处理意见');
  Object.assign(r, { status: '已处理', result, reply: reply.trim(), handledBy: c.user.id, handledAt: c.now });
  writeLog(c, `处理${r.kind}申请`, `${r.no} ${r.title}：${result}`);
  c.w.lc.notices.unshift({ id: `N${++c.w.lc.seq}`, time: c.now, to: r.by, text: `${r.kind}申请已处理（${result}）：${r.title}`, link: r.kind.includes('筛选项') ? '/library/dimensions?requests=1' : '/library/indicators?requests=1' });
}

/* ---------- 参数中心 ---------- */
export const PARAM_CATEGORIES = ['折比', '费率', '阈值', '其他'] as const;
export type ParamCategory = (typeof PARAM_CATEGORIES)[number];
export const paramCategory = (p: ParamItem): ParamCategory => p.category ?? (/折标|折比|折算/.test(p.name) ? '折比' : /费用率|佣金率|价值率|费率/.test(p.name) ? '费率' : /阈值|门槛|标准/.test(p.name) ? '阈值' : '其他');
export function paramVersions(lc: LCState, p: ParamItem): ParamVersion[] {
  const saved = adminOf(lc).paramVersions[p.id];
  if (saved?.length) return saved;
  return [{ v: 1, value: p.value, from: p.from, to: p.to, by: p.owner, at: `${p.from} 00:00`, cancelled: Array.isArray(saved) }];
}
export type VersionState = '当前生效' | '待生效' | '已失效' | '已撤销';
export const versionState = (v: ParamVersion, today: string): VersionState => (v.cancelled ? '已撤销' : v.from > today ? '待生效' : v.to < today ? '已失效' : '当前生效');
/** 业务日期当天生效的版本；没有生效版本时（已过期）取最近一个已失效版本 */
export function currentVersion(lc: LCState, p: ParamItem, today: string): ParamVersion & { state: VersionState } {
  const vs = paramVersions(lc, p);
  const cur = vs.find((v) => versionState(v, today) === '当前生效') ?? [...vs].reverse().find((v) => !v.cancelled && v.from <= today) ?? vs.find(v => !v.cancelled) ?? vs[vs.length - 1];
  return { ...cur, state: versionState(cur, today) };
}
export const pendingVersion = (lc: LCState, p: ParamItem, today: string) => paramVersions(lc, p).find((v) => !v.cancelled && v.from > today);

const scopeOf = (p: ParamItem) => ({ org: flatOrgs.find((o) => o.id !== 'HQ' && p.scope.includes(o.name)), channel: p.scope.includes('全渠道') ? undefined : p.scope.match(/(个险|收展|银代|团险|财富)渠道/)?.[1] });
export const scopeText = (orgId?: string, channel?: string) => [orgId && orgId !== 'HQ' ? orgName(orgId) : '', channel ? `${channel}渠道` : ''].filter(Boolean).join(' · ') || '全渠道';

/** 维护权限：标准库与参数维护岗位；渠道部门负责人可维护本机构、本渠道的参数（公司级限总公司） */
export function canEditParam(lc: LCState, u: User, p: ParamItem): boolean {
  if (p.source !== '本系统维护') return false;
  if (hasPerm(lc, u, 'lib.manage')) return true;
  if (u.role !== 'deptHead') return false;
  const s = scopeOf(p);
  if (u.channel && s.channel && s.channel !== u.channel) return false;
  return p.level === '公司级' ? u.orgId === 'HQ' : !!s.org && s.org.id === branchOf(u.orgId);
}
export const canAddParam = (lc: LCState, u: User) => hasPerm(lc, u, 'lib.manage') || u.role === 'deptHead';

function ensureVersions(c: Ctx, p: ParamItem) {
  const store = ownAdmin(c).paramVersions;
  if (!store[p.id]?.length) store[p.id] = paramVersions(c.w.lc, p).map(v => ({ ...v }));
  return store[p.id];
}
const today = (c: Ctx) => c.now.slice(0, 10);

/** 修订参数：生成新版本。生效日期为当日的立即生效；晚于当日的登记为待生效版本，到期自动接替 */
export function reviseParam(c: Ctx, id: string, x: { value: string; from: string; to: string; note: string }) {
  const p = c.w.lc.settings.params.find((y) => y.id === id) ?? fail('参数不存在');
  if (!canEditParam(c.w.lc, c.user, p)) fail(p.source === '本系统维护' ? '该参数不在您的维护范围' : '数据中台同步的参数不可在本系统修改');
  if (!x.value.trim()) fail('请填写参数值');
  if (!x.note.trim()) fail('请填写调整原因');
  if (x.from < today(c)) fail('生效日期不得早于当日；已发生期间的参数值不追溯调整');
  if (x.to < x.from) fail('截止日期不得早于生效日期');
  const vs = ensureVersions(c, p);
  if (vs.some((v) => !v.cancelled && v.from > today(c))) fail('已有待生效版本，请先撤销后再修订');
  const cur = vs.find((v) => versionState(v, today(c)) === '当前生效');
  const next: ParamVersion = { v: Math.max(...vs.map((v) => v.v)) + 1, value: x.value.trim(), from: x.from, to: x.to, by: whoText(c.user), at: c.now, note: x.note.trim() };
  if (cur && cur.to >= x.from) { next.prevTo = cur.to; cur.to = addDays(x.from, -1); }
  vs.push(next);
  if (x.from === today(c)) Object.assign(p, { value: next.value, from: next.from, to: next.to });
  else if (cur) p.to = cur.to;
  writeLog(c, '修订参数', `${p.id} ${p.name}：v${next.v} ${next.value}，${x.from} 起生效`);
  return next.v;
}
/** 撤销待生效版本：恢复上一版本原定的截止日期 */
export function cancelPendingParam(c: Ctx, id: string) {
  const p = c.w.lc.settings.params.find((y) => y.id === id) ?? fail('参数不存在');
  if (!canEditParam(c.w.lc, c.user, p)) fail('该参数不在您的维护范围');
  const vs = ensureVersions(c, p);
  const gone = vs.find((v) => versionState(v, today(c)) === '待生效') ?? fail('没有待生效的版本');
  gone.cancelled = true;
  const prev = vs.find((v) => !v.cancelled && v.to === addDays(gone.from, -1));
  if (prev && gone.prevTo) { prev.to = gone.prevTo; if (versionState(prev, today(c)) === '当前生效') p.to = prev.to; }
  writeLog(c, '撤销参数待生效版本', `${p.id} ${p.name}：v${gone.v} ${gone.value}`);
}
export interface NewParam { name: string; category: ParamCategory; level: '公司级' | '机构级'; orgId?: string; channel?: string; value: string; from: string; to: string; note?: string }
export function addParam(c: Ctx, x: NewParam): string {
  const lc = c.w.lc; const u = c.user;
  if (!canAddParam(lc, u)) fail('当前岗位不能新增参数');
  const admin = hasPerm(lc, u, 'lib.manage');
  if (!x.name.trim() || !x.value.trim()) fail('请填写参数名称与参数值');
  if (x.to < x.from) fail('截止日期不得早于生效日期');
  if (x.level === '机构级' && (!x.orgId || x.orgId === 'HQ')) fail('机构级参数须选择适用的分公司');
  if (!admin && x.level === '公司级' && u.orgId !== 'HQ') fail('公司级参数由总公司渠道部门维护');
  if (!admin && x.level === '机构级' && x.orgId !== branchOf(u.orgId)) fail('只能新增本机构的参数');
  if (!admin && u.channel && x.channel !== u.channel) fail(`只能新增${u.channel}渠道的参数`);
  const scope = scopeText(x.level === '机构级' ? x.orgId : undefined, x.channel);
  if (lc.settings.params.some((p) => p.name === x.name.trim() && p.level === x.level && p.scope === scope)) fail('同名称、同适用范围的参数已存在，请在原参数上修订');
  const id = `PA-${String(lc.settings.params.reduce((n, p) => Math.max(n, Number(p.id.slice(3)) || 0), 0) + 1).padStart(2, '0')}`;
  const p: ParamItem = { id, name: x.name.trim(), level: x.level, owner: u.dept, value: x.value.trim(), scope, from: x.from, to: x.to, source: '本系统维护', category: x.category };
  lc.settings.params.push(p);
  ownAdmin(c).paramVersions[id] = [{ v: 1, value: p.value, from: p.from, to: p.to, by: whoText(u), at: c.now, note: x.note?.trim() || '新增参数' }];
  writeLog(c, '新增参数', `${id} ${p.name}（${p.level}，${scope}）：${p.value}`);
  return id;
}

const PREMIUM = ['IDX-01', 'IDX-02', 'IDX-03', 'IDX-04', 'IDX-60', 'IDX-64'];
/** 适用方案：在参数的适用范围与有效期内、且用到相关指标的方案（折比看保费类指标，继续率、参会率阈值看对应指标） */
export function paramSchemes(p: ParamItem, schemes: Scheme[]): Scheme[] {
  const s = scopeOf(p); const cat = paramCategory(p);
  const need = cat === '折比' ? PREMIUM : /继续率/.test(p.name) ? ['IDX-34', 'IDX-22'] : /参会率/.test(p.name) ? ['IDX-30'] : /出勤/.test(p.name) ? ['IDX-66', 'IDX-17', 'IDX-50'] : null;
  return schemes.filter((x) => (!s.channel || x.basic.channel === s.channel) && (!s.org || inOrg(s.org.id, x.basic.orgId))
    && overlap(x.basic.periodStart, x.basic.periodEnd, p.from, p.to) && (!need || x.measures.some((m) => need.includes(m.source.indicatorId))));
}
export const paramMatchRule = (p: ParamItem) => { const cat = paramCategory(p); return `适用范围（${p.scope}）与有效期内${cat === '折比' ? '、使用保费类指标' : /继续率|参会率|出勤/.test(p.name) ? '、使用对应指标' : ''}的方案`; };

export interface SchemeParam { key: string; scheme: Scheme; indicator: string; label: string; value: string; category: ParamCategory }
/** 方案级参数：在方案配置的指标中设置的阈值与折算比例，随方案审批生效 */
export function schemeParams(schemes: Scheme[]): SchemeParam[] {
  return schemes.flatMap((s) => s.measures.flatMap((m) => {
    const base = indicators.find((i) => i.id === m.source.indicatorId);
    const name = m.ref?.name ?? base?.name ?? m.source.indicatorId;
    const th = (base?.params ?? []).filter((d) => d.type === 'number' && m.source.params?.[d.key] != null).map((d): SchemeParam => ({ key: `${s.id}-${m.id}-${d.key}`, scheme: s, indicator: name, label: d.label, value: `${m.source.params![d.key]}${d.unit ? ` ${d.unit}` : ''}`, category: '阈值' }));
    const cv = (m.conversions ?? []).map((x, i): SchemeParam => ({ key: `${s.id}-${m.id}-c${i}`, scheme: s, indicator: name, label: x.label, value: `${Math.round(x.factor * 1000) / 10}%`, category: '折比' }));
    return [...th, ...cv];
  }));
}

/** 数据中台同步参数的明细（按产品）：取值随中台同步，本系统只读 */
export function syncedDetail(p: ParamItem, products: string[]): { product: string; value: string }[] {
  const r = rng(`param-${p.id}`);
  const [lo, hi] = /佣金率/.test(p.name) ? [0.18, 0.42] : /价值率/.test(p.name) ? [0.12, 0.38] : [0.22, 0.5];
  return products.filter((x) => x !== '其他').slice(0, 12).map((product) => ({ product, value: `${(Math.round((lo + r() * (hi - lo)) * 1000) / 10).toFixed(1)}%` }));
}
export const syncTime = (today_: string) => `${today_} 03:00`;

/* ---------- 预算科目对照 ---------- */
/** 维护：总公司财务岗位或标准库维护岗位；审核：总公司财务岗位，且不得审核本人提交的变更 */
export const canMaintainSubject = (lc: LCState, u: User) => hasPerm(lc, u, 'lib.manage') || (u.orgId === 'HQ' && (u.role === 'finance' || u.role === 'budget'));
export const canReviewSubject = (u: User, ch: SubjectChange) => ch.status === '待审核' && u.orgId === 'HQ' && (u.role === 'finance' || u.role === 'budget') && ch.by !== u.id;
/** 在用但尚未建立对照的预算科目（子类默认科目、预算池科目） */
export function missingSubjects(lc: LCState): { subject: string; usedBy: string }[] {
  const have = new Set(lc.settings.subjectMap.map((x) => x.subject));
  const out = new Map<string, string[]>();
  Object.entries(defaultBudgetSubject).forEach(([sub, subject]) => { if (!have.has(subject)) out.set(subject, [...(out.get(subject) ?? []), sub]); });
  lc.pools.forEach((p) => { if (!have.has(p.subject) && !out.has(p.subject)) out.set(p.subject, []); });
  const label = (code: string) => categories.flatMap((c) => c.children).find((x) => x.value === code)?.label ?? code;
  return [...out].map(([subject, subs]) => ({ subject, usedBy: subs.length ? `${subs.map(label).join('、')}的默认科目` : '预算池' }));
}
export function submitSubjectChange(c: Ctx, x: { kind: SubjectChange['kind']; subject: string; account?: string; costCenter?: string; note: string }): string {
  const lc = c.w.lc;
  if (!canMaintainSubject(lc, c.user)) fail('预算科目对照由总公司财务岗位维护');
  if (!x.note.trim()) fail('请填写变更说明');
  const a = ownAdmin(c);
  const subject = x.subject.trim();
  if (!subject) fail('请填写预算科目');
  if (a.subjectChanges.some((y) => y.status === '待审核' && y.subject === subject)) fail('该预算科目已有待审核的变更');
  const before = lc.settings.subjectMap.find((y) => y.subject === subject);
  if (x.kind === '新增' && before) fail('该预算科目已建立对照，请使用修改');
  if (x.kind !== '新增' && !before) fail('该预算科目尚未建立对照');
  if (x.kind === '删除' && lc.pools.some((p) => p.subject === subject)) fail('该预算科目已有预算池在用，不可删除对照');
  let after: SubjectRow | undefined;
  if (x.kind !== '删除') {
    if (!x.account?.trim() || !x.costCenter?.trim()) fail('请填写财务科目与成本中心');
    after = { subject, account: x.account!.trim(), costCenter: x.costCenter!.trim() };
    if (before && before.account === after.account && before.costCenter === after.costCenter) fail('内容没有变化');
  }
  const reviewers = activeUsers(lc).filter(u => u.orgId === 'HQ' && (u.role === 'finance' || u.role === 'budget') && u.id !== c.user.id);
  if (!reviewers.length) fail('缺少另一位在岗的总公司财务审核岗或预算管理岗，请补齐审核岗位后再提交');
  const id = `SC-${a.subjectChanges.reduce((n, y) => Math.max(n, Number(y.id.slice(3)) || 0), 0) + 1}`;
  a.subjectChanges.unshift({ id, kind: x.kind, subject, before: before && { ...before }, after, note: x.note.trim(), by: c.user.id, at: c.now, status: '待审核' });
  writeLog(c, `提交预算科目对照${x.kind}`, subject);
  reviewers.forEach((u) => lc.notices.unshift({ id: `N${++lc.seq}`, time: c.now, to: u.id, text: `预算科目对照变更待审核：${subject}`, link: '/library/params?tab=s' }));
  return id;
}
export function reviewSubjectChange(c: Ctx, id: string, pass: boolean, reply: string) {
  const lc = c.w.lc;
  const ch = ownAdmin(c).subjectChanges.find((y) => y.id === id) ?? fail('变更记录不存在');
  if (!canReviewSubject(c.user, ch)) fail(ch.by === c.user.id ? '不得审核本人提交的变更' : '预算科目对照变更由总公司财务岗位审核');
  if (!pass && !reply.trim()) fail('退回须填写审核意见');
  Object.assign(ch, { status: pass ? '已生效' : '已退回', reviewer: c.user.id, reviewedAt: c.now, reply: reply.trim() || undefined });
  if (pass) {
    const i = lc.settings.subjectMap.findIndex((y) => y.subject === ch.subject);
    if (ch.kind === '删除') { if (i >= 0) lc.settings.subjectMap.splice(i, 1); }
    else if (i >= 0) lc.settings.subjectMap[i] = { ...ch.after! };
    else lc.settings.subjectMap.push({ ...ch.after! });
  }
  writeLog(c, `预算科目对照变更审核${pass ? '通过' : '退回'}`, ch.subject);
  lc.notices.unshift({ id: `N${++lc.seq}`, time: c.now, to: ch.by, text: `预算科目对照变更${pass ? '已生效' : '被退回'}：${ch.subject}`, link: '/library/params?tab=s' });
}

/* ---------- 方案分类 ---------- */
const LEDGER = ['JG', 'KH'];
export interface CategoryRow { key: string; code: string; name: string; level: '大类' | '子类'; kind: string; subject?: string; mapped?: boolean; output?: string; schemes: number; running: number; children?: CategoryRow[] }
/** 大类—子类及其对应关系：默认预算科目（是否已建立财务科目对照）、核心产出指标（方案评价口径）、在用方案数 */
export function categoryRows(lc: LCState, schemes: Scheme[]): CategoryRow[] {
  const have = new Set(lc.settings.subjectMap.map((x) => x.subject));
  const live = schemes.filter((s) => s.status !== 'archived');
  return categories.map((c) => {
    const kind = LEDGER.includes(c.value) ? '台账登记型' : '规则配置型';
    const children = c.children.map((s): CategoryRow => {
      const mine = live.filter((x) => x.basic.subCategory === s.value);
      const meta = outputMeta({ basic: { category: c.value, subCategory: s.value } } as Scheme);
      return { key: s.value, code: s.value, name: s.label, level: '子类', kind, subject: defaultBudgetSubject[s.value], mapped: have.has(defaultBudgetSubject[s.value]), output: `${meta.label}（${meta.unit}）`, schemes: mine.length, running: mine.filter((x) => ['approved', 'running', 'settling'].includes(x.status)).length };
    });
    return { key: c.value, code: c.value, name: c.label, level: '大类', kind, schemes: children.reduce((n, x) => n + x.schemes, 0), running: children.reduce((n, x) => n + x.running, 0), children };
  });
}
