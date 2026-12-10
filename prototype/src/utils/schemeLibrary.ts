/**
 * 方案库：优秀方案的入库候选识别、萃取、入库审核、引用与引用后的评价回写（跨案例检验）。
 * 闭环：方案评价 → 入库候选 → 萃取并审核 → 已发布模板被新方案引用 → 引用方案的评价结果回写到模板。
 * 模板不复制规则内容，引用时取源方案的规则配置；可继承内容与须重填内容见 inheritParts / applyTemplate。
 */
import type { Scheme } from '@/types/scheme';
import type { Doc, EvalMetrics, LCState, Runtime, Template, User } from '@/types/lifecycle';
import { BizError, type Ctx, type World } from './engine';
import { branchOf, canOperate, pct, wan } from './lc';
import { draftText, effOf, evalAnalysis, suggestFollowUp, suggestRating, vsBenchmark } from './evaluation';
import { effectivePayChannels } from './labels';
import { measureName } from './describe';
import { hasPerm } from './guard';
import { orgName } from '@/mock/library';
import { activeUsers } from './effectiveUsers';
import { HEBEI_ORG, USERS } from '@/mock/users';
import { makeDateShifter, prefillCopiedDates } from './checks';

const fail: (m: string) => never = (m) => { throw new BizError(m); };
const who = (c: Ctx) => `${c.user.name}（${c.user.dept}）`;
const label = (u: User) => `${u.name}（${u.dept}）`;

/* ---------- 入库规则（阈值在界面“入库与检验规则”中公示） ---------- */
export const LIB_RULE = { ratings: ['优秀', '良好'], targetRate: 0.95, budgetMin: 0.7, budgetMax: 1, clawMax: 0.05, verifyGood: 2 };
export const LIB_RULE_TEXT: { title: string; text: string }[] = [
  { title: '评价等级', text: '方案评价已审批通过，评价等级为优秀或良好' },
  { title: '目标达成', text: `目标达成率不低于 ${pct(LIB_RULE.targetRate, 0)}` },
  { title: '投入产出', text: '投产比不低于同类基准（人员类产出为单位投入不高于同类基准）；暂无同类已评价方案时不作要求' },
  { title: '预算执行', text: `预算执行率在 ${pct(LIB_RULE.budgetMin, 0)} 至 ${pct(LIB_RULE.budgetMax, 0)} 之间：未超预算，且立项测算与实际偏离不大` },
  { title: '追回', text: `已追回金额占已兑现毛额不超过 ${pct(LIB_RULE.clawMax, 0)}` },
  { title: '规则完整', text: '方案按规则配置建立（台账登记型方案没有可继承的规则结构，不入库）' },
];

export const tplStatus = (t: Template) => t.status ?? '已发布';
export const TPL_STATUS_COLOR: Record<string, string> = { 待审核: 'gold', 已发布: 'green', 已停用: 'default' };

export interface CheckItem { key: string; label: string; value: string; pass: boolean; note?: string }
/** 入库条件核对 */
export function candidateCheck(rt: Runtime, doc: Doc | undefined): { items: CheckItem[]; ok: boolean; reason: string } {
  const m = doc?.payload.metrics;
  if (!doc || doc.status !== 'approved' || !m) return { items: [], ok: false, reason: '方案评价尚未审批通过' };
  const vb = vsBenchmark(m);
  const eff = effOf(m);
  const claw = (m.gross ?? 0) > 0 ? (m.clawed ?? 0) / (m.gross ?? 1) : 0;
  const items: CheckItem[] = [
    { key: 'rating', label: '评价等级', value: doc.payload.rating ?? '—', pass: LIB_RULE.ratings.includes(doc.payload.rating ?? '') },
    { key: 'target', label: '目标达成率', value: pct(m.targetRate), pass: (m.targetRate ?? 0) >= LIB_RULE.targetRate },
    { key: 'eff', label: eff.label.replace(/（.*$/, ''), value: eff.value, pass: vb ? vb.better : true, note: vb ? `同类基准 ${eff.bench}` : '暂无同类基准' },
    { key: 'budget', label: '预算执行率', value: pct(m.budgetRate), pass: m.budgetRate >= LIB_RULE.budgetMin && m.budgetRate <= LIB_RULE.budgetMax },
    { key: 'claw', label: '追回占比', value: pct(claw), pass: claw <= LIB_RULE.clawMax },
    { key: 'kind', label: '规则配置', value: rt.kind === 'rule' ? '是' : '台账登记', pass: rt.kind === 'rule' },
  ];
  const bad = items.filter((x) => !x.pass);
  return { items, ok: !bad.length, reason: bad.length ? `未达入库条件：${bad.map((x) => `${x.label} ${x.value}`).join('、')}` : '各项入库条件均达到' };
}

export interface Candidate { s: Scheme; rt: Runtime; doc: Doc; m: EvalMetrics; check: ReturnType<typeof candidateCheck>; byEvaluator: boolean }
/** 入库候选：评价已通过、尚未萃取的方案。达到入库条件的由系统推荐；未达条件但评价人推荐的也列入，由审核人判断 */
export function candidates(lc: Pick<LCState, 'docs' | 'runtimes' | 'templates'>, schemes: Scheme[]): Candidate[] {
  return schemes.filter((s) => s.status === 'evaluated' && !lc.templates.some((t) => t.fromSchemeId === s.id)).flatMap((s) => {
    const rt = lc.runtimes.find((r) => r.schemeId === s.id);
    const doc = lc.docs.find((d) => d.type === 'evaluate' && d.schemeIds[0] === s.id && d.status === 'approved');
    if (!rt || !doc?.payload.metrics) return [];
    const check = candidateCheck(rt, doc);
    return [{ s, rt, doc, m: doc.payload.metrics, check, byEvaluator: !!doc.payload.recommend }];
  }).sort((a, b) => Number(b.check.ok) - Number(a.check.ok) || Number(b.byEvaluator) - Number(a.byEvaluator));
}
export const canExtract = (c: Candidate) => c.rt.kind === 'rule' && (c.check.ok || c.byEvaluator);

/* ---------- 可继承内容与须重填内容 ---------- */
export interface PartItem { key: string; label: string; text: string }
const REL: Record<string, string> = { self: '本人', directGroup: '直辖组', team: '所辖团队', org: '本机构' };
export function inheritParts(s: Scheme, keepAmounts = false): { keep: PartItem[]; refill: PartItem[] } {
  const st = s.settlement;
  const channels = effectivePayChannels(s);
  const mode = (r: Scheme['rewards'][number]) => {
    const x = r.standard as { mode?: string; rows?: unknown[]; pick?: string; method?: string };
    return x.mode === 'conditional' ? `按条件分档（${x.rows?.length ?? 0} 档${x.pick === 'highest' ? '，择高' : ''}）` : x.mode === 'tier' ? `按指标分档（${x.rows?.length ?? 0} 档${x.method === 'highest' ? '，整档适用' : ''}）` : '统一标准';
  };
  const names = s.measures.map((m) => measureName(m, s.measures)).filter(Boolean);
  const keep: PartItem[] = [
    { key: 'object', label: '方案对象', text: `奖励对象为${s.participants.objectType === 'org' ? '机构' : '个人'}；统计范围：${s.participants.scopes.map((x) => REL[x.relation] ?? x.relation).join('、') || '本人'}；参加条件 ${s.participants.eligibility.items.length} 项` },
    { key: 'measure', label: '指标口径', text: names.length ? `${names.length} 个指标：${names.slice(0, 6).join('、')}${names.length > 6 ? ' 等' : ''}` : '沿用源方案的指标口径' },
    { key: 'reward', label: '奖励结构与档位关系', text: s.rewards.map((r) => `${r.name}：${mode(r)}`).join('；') || '—' },
    { key: 'control', label: '约束条款', text: [channels.length ? `发放方式：${channels.join('、')}` : '', st.schemeCap.enabled ? '设方案总额上限' : '', st.clawbacks.length ? `追回条款 ${st.clawbacks.length} 条（${st.clawbacks.map((x) => x.trigger).join('、')}）` : '', st.tax ? `计税：${st.tax}` : ''].filter(Boolean).join('；') || '—' },
  ];
  const refill: PartItem[] = [
    { key: 'period', label: '方案期间', text: `源方案 ${s.basic.periodStart} 至 ${s.basic.periodEnd}；引用时填写新期间，时间节点随之平移并逐项核对` },
    { key: 'budget', label: '预算金额', text: `源方案 ${wan(s.basic.budgetAmount)}元，不带入` },
    { key: 'target', label: '目标值', text: s.basic.targets.length ? `保留目标指标（${s.basic.targets.map((t) => t.label).join('、')}），目标值清空` : '源方案未设量化目标' },
    { key: 'org', label: '适用机构', text: '机构范围与参加名单不带入，按引用机构重新选择' },
    { key: 'cross', label: '与同期其他方案的关系', text: '不带入，按新方案期间重新确认' },
    { key: 'amount', label: '金额档位', text: keepAmounts ? '保留源方案的金额档位，引用后可调整' : '带入源方案数值供参考，引用后逐项标为待核定' },
  ];
  return { keep, refill };
}

/* ---------- 两级方案库：总公司方案库全辖可见可引用；本机构方案库限来源分公司及下辖 ---------- */
export type TplLevel = 'hq' | 'org';
export const TPL_LEVEL_TEXT: Record<TplLevel, string> = { hq: '总公司方案库', org: '本机构方案库' };
type Promotion = NonNullable<Template['promotions']>[number];
const isHQ = (u: Pick<User, 'orgId'>) => branchOf(u.orgId) === 'HQ';
const sameChannel = (u: User, t: Template) => !u.channel || !t.channel || u.channel === t.channel;
/** 来源机构：模板登记的机构；早期模板未登记的取源方案的制定机构 */
export const tplOrg = (t: Template, schemes?: Scheme[]) => t.orgId ?? schemes?.find((s) => s.id === t.fromSchemeId)?.basic.orgId ?? 'HQ';
/** 所属方案库：未登记的按来源机构推导（总公司萃取的属总公司方案库，其余属本机构方案库） */
export const tplLevel = (t: Template, schemes?: Scheme[]): TplLevel => t.level ?? (branchOf(tplOrg(t, schemes)) === 'HQ' ? 'hq' : 'org');
/** 管理机构：总公司方案库由总公司管理；本机构方案库由来源机构所属分公司管理 */
const libOrg = (t: Template, schemes?: Scheme[]) => (tplLevel(t, schemes) === 'hq' ? 'HQ' : branchOf(tplOrg(t, schemes)));
/** 可见：总公司方案库已审核的模板全辖可见；本机构方案库限本分公司及下辖，总公司人员可浏览各分公司的本机构方案库 */
export const tplVisibleTo = (t: Template, u: User, schemes?: Scheme[]) => (tplLevel(t, schemes) === 'hq'
  ? isHQ(u) || (tplStatus(t) !== '待审核' && t.review?.result !== '不予入库')
  : u.role === 'admin' || isHQ(u) || branchOf(u.orgId) === branchOf(tplOrg(t, schemes)));
/** 可引用：已发布，且属总公司方案库或本分公司的本机构方案库（总公司引用分公司模板须先采纳为总公司模板） */
export const tplUsableBy = (t: Template, u: User, schemes?: Scheme[]) => tplStatus(t) === '已发布'
  && (tplLevel(t, schemes) === 'hq' || branchOf(u.orgId) === branchOf(tplOrg(t, schemes)));
export const lastPromotion = (t: Template): Promotion | undefined => t.promotions?.[t.promotions.length - 1];
/** 升入总公司方案库的记录（推荐通过或总公司采纳） */
export const promotedBy = (t: Template): Promotion | undefined => (t.level === 'hq' ? [...(t.promotions ?? [])].reverse().find((p) => p.status === '通过') : undefined);

/* ---------- 审核与维护权限 ---------- */
/** 入库审核、停用与恢复：模板所属方案库管理机构的渠道部门负责人（本机构方案库为来源分公司，总公司方案库为总公司） */
export const canReview = (u: User, t: Template) => u.role === 'deptHead' && u.orgId === libOrg(t) && sameChannel(u, t);
export const reviewersOf = (t: Template, lc: LCState) => activeUsers(lc).filter((u) => canReview(u, t));
function requiredReviewers(lc: LCState, t: Template) {
  const reviewers = reviewersOf(t, lc);
  if (!reviewers.length) fail(`缺少在岗的${orgName(libOrg(t))}${t.channel ?? ''}渠道部门负责人，请补齐审核岗位后再提交`);
  return reviewers;
}
type PermLC = Pick<LCState, 'settings'>;
/** 修订：本机构方案库的模板由来源机构经办或审核人修订；升入总公司方案库后由总公司经办或审核人修订 */
export const canMaintain = (lc: PermLC, u: User, t: Template) => canReview(u, t)
  || (hasPerm(lc, u, 'eval.create') && (tplLevel(t) === 'hq' ? canOperate(u, 'HQ', t.channel) : !!t.orgId && canOperate(u, t.orgId, t.channel)));
/** 推荐至总公司方案库：来源机构的经办岗位，对已发布的本机构模板发起 */
export const canRecommend = (lc: PermLC, u: User, t: Template) => tplLevel(t) === 'org' && tplStatus(t) === '已发布' && lastPromotion(t)?.status !== '待审核'
  && !!t.orgId && hasPerm(lc, u, 'eval.create') && canOperate(u, t.orgId, t.channel);
/** 推荐审核：总公司对口渠道部门负责人 */
export const canPromoteReview = (u: User, t: Template) => lastPromotion(t)?.status === '待审核' && u.role === 'deptHead' && u.orgId === 'HQ' && sameChannel(u, t);
export const promoteReviewersOf = (t: Template, lc: LCState) => activeUsers(lc).filter((u) => u.role === 'deptHead' && u.orgId === 'HQ' && sameChannel(u, t));
/** 采纳为总公司模板：总公司经办或部门负责人，对分公司已发布的本机构模板办理 */
export const canAdopt = (lc: PermLC, u: User, t: Template) => tplLevel(t) === 'org' && tplStatus(t) === '已发布' && lastPromotion(t)?.status !== '待审核'
  && u.orgId === 'HQ' && (u.role === 'deptHead' || (u.role === 'handler' && hasPerm(lc, u, 'eval.create'))) && sameChannel(u, t);

/* ---------- 萃取、审核、维护 ---------- */
export interface ExtractForm { name: string; scene: string; highlights: string; cautions?: string; channels?: Template['channels']; orgTypes?: string[]; keepAmounts?: boolean }
export function submitTemplate(c: Ctx, schemeId: string, x: ExtractForm): string {
  const lc = c.w.lc;
  const s = c.w.schemes.find((v) => v.id === schemeId) ?? fail('方案不存在');
  const rt = lc.runtimes.find((r) => r.schemeId === schemeId) ?? fail('方案不存在');
  if (!hasPerm(lc, c.user, 'eval.create') || !canOperate(c.user, s.basic.orgId, s.basic.channel)) fail('仅方案制定机构的经办岗位可以办理萃取');
  if (s.status !== 'evaluated') fail('方案评价完成后方可萃取入库');
  if (rt.kind !== 'rule') fail('台账登记型方案没有可继承的规则结构，不能萃取入库');
  if (lc.templates.some((t) => t.fromSchemeId === schemeId)) fail('该方案已萃取，请在方案库中修订原模板');
  if (!x.name.trim()) fail('请填写模板名称');
  if (!x.scene.trim()) fail('请填写适配场景');
  if (!x.highlights.trim()) fail('请填写激励逻辑要点');
  const doc = lc.docs.find((d) => d.type === 'evaluate' && d.schemeIds[0] === schemeId && d.status === 'approved');
  if (!doc?.payload.metrics || (!candidateCheck(rt, doc).ok && !doc.payload.recommend)) fail('方案须通过评价审核，并达到入库条件或由评价人推荐');
  const id = `T${lc.seq + 1}`;
  const t: Template = { id, name: x.name.trim(), fromSchemeId: schemeId, subCategory: s.basic.subCategory, scene: x.scene.trim(), highlights: x.highlights.trim(), by: who(c), at: c.now, uses: 0,
    status: '待审核', version: 1, level: branchOf(s.basic.orgId) === 'HQ' ? 'hq' : 'org', orgId: s.basic.orgId, channel: s.basic.channel, channels: x.channels?.length ? x.channels : [s.basic.channel], orgTypes: x.orgTypes ?? [], cautions: x.cautions?.trim(), keepAmounts: !!x.keepAmounts,
    evidence: doc?.payload.metrics ? { rating: doc.payload.rating, metrics: doc.payload.metrics, docId: doc.id } : undefined, refs: [], favorites: [], history: [{ version: 1, at: c.now, by: who(c), note: '萃取并提交入库审核' }] };
  const reviewers = requiredReviewers(c.w.lc, t);
  lc.seq++;
  lc.templates.unshift(t);
  reviewers.forEach((u) => lc.notices.unshift({ id: `N${++lc.seq}`, time: c.now, to: u.id, text: `方案模板「${t.name}」提交入库审核`, link: '/scheme-library?tab=review' }));
  lc.logs.unshift({ time: c.now, user: who(c), action: '萃取方案模板', target: t.name });
  return id;
}
const tplOf = (c: Ctx, id: string) => c.w.lc.templates.find((t) => t.id === id) ?? fail('模板不存在');
export function reviewTemplate(c: Ctx, id: string, pass: boolean, comment?: string) {
  const t = tplOf(c, id);
  if (tplStatus(t) !== '待审核') fail('该模板不在待审核状态');
  if (!canReview(c.user, t)) fail(tplLevel(t) === 'hq' ? '总公司方案库的入库审核由总公司渠道部门负责人办理' : '本机构方案库的入库审核由来源机构所属分公司的渠道部门负责人办理');
  if (!pass && !comment?.trim()) fail('不予入库须填写审核意见');
  t.status = pass ? '已发布' : '已停用';
  t.review = { by: who(c), at: c.now, result: pass ? '通过' : '不予入库', comment: comment?.trim() || undefined };
  (t.history ??= []).push({ version: t.version ?? 1, at: c.now, by: who(c), note: pass ? '入库审核通过，发布' : `不予入库：${comment?.trim()}` });
  c.w.lc.logs.unshift({ time: c.now, user: who(c), action: pass ? '模板入库审核通过' : '模板不予入库', target: t.name });
}
export function setTemplateEnabled(c: Ctx, id: string, enabled: boolean, note?: string) {
  const t = tplOf(c, id);
  if (!canReview(c.user, t)) fail(tplLevel(t) === 'hq' ? '总公司方案库模板的停用与恢复由总公司渠道部门负责人办理' : '本机构方案库模板的停用与恢复由来源机构所属分公司的渠道部门负责人办理');
  if (!enabled && lastPromotion(t)?.status === '待审核') fail('该模板已推荐至总公司方案库、尚待审核，请待审核办结后再停用');
  if (tplStatus(t) === '待审核') fail('待审核的模板请先办理入库审核');
  if (enabled && t.review?.result === '不予入库') fail('该模板未通过审核，请修订后重新提交');
  if (!enabled && !note?.trim()) fail('请填写停用原因');
  t.status = enabled ? '已发布' : '已停用';
  (t.history ??= []).push({ version: t.version ?? 1, at: c.now, by: who(c), note: enabled ? '恢复发布' : `停用：${note?.trim()}` });
}
/** 修订：萃取机构的经办或审核人可修订说明内容，版本号递增；经办修订后须重新审核 */
export function reviseTemplate(c: Ctx, id: string, x: ExtractForm, note: string) {
  const t = tplOf(c, id);
  const reviewer = canReview(c.user, t);
  if (!canMaintain(c.w.lc, c.user, t)) fail(tplLevel(t) === 'hq' ? '总公司方案库的模板由总公司经办岗位或审核人修订' : '仅萃取机构的经办岗位或审核人可以修订模板');
  if (!reviewer && lastPromotion(t)?.status === '待审核') fail('该模板已推荐至总公司方案库、尚待审核，请待审核办结后再修订');
  if (!x.name.trim() || !x.scene.trim() || !x.highlights.trim()) fail('模板名称、适配场景、激励逻辑要点不能为空');
  if (!note.trim()) fail('请填写修订说明');
  const resubmit = !reviewer || t.review?.result === '不予入库';
  const reviewers = resubmit ? requiredReviewers(c.w.lc, t) : [];
  Object.assign(t, { name: x.name.trim(), scene: x.scene.trim(), highlights: x.highlights.trim(), cautions: x.cautions?.trim(), channels: x.channels?.length ? x.channels : t.channels, orgTypes: x.orgTypes ?? t.orgTypes, keepAmounts: !!x.keepAmounts });
  t.version = (t.version ?? 1) + 1;
  if (resubmit) {
    t.status = '待审核';
    t.review = undefined;
    reviewers.forEach((u) => c.w.lc.notices.unshift({ id: `N${++c.w.lc.seq}`, time: c.now, to: u.id, text: `方案模板「${t.name}」v${t.version} 修订后提交入库审核`, link: '/scheme-library?tab=review' }));
  }
  (t.history ??= []).push({ version: t.version, at: c.now, by: who(c), note: `修订：${note.trim()}${resubmit ? '（待重新审核）' : ''}` });
}
export function toggleFavorite(c: Ctx, id: string) {
  const t = tplOf(c, id);
  if (!tplVisibleTo(t, c.user, c.w.schemes)) fail('该模板属于其他机构的本机构方案库，当前机构不可查看和引用');
  const org = c.user.orgId;
  t.favorites = t.favorites?.includes(org) ? t.favorites.filter((x) => x !== org) : [...(t.favorites ?? []), org];
}

/* ---------- 推荐至总公司方案库、总公司采纳（模板跨机构流动的唯一通道） ---------- */
const note = (t: Template, c: Ctx, text: string) => (t.history ??= []).push({ version: t.version ?? 1, at: c.now, by: who(c), note: text });
const notify = (c: Ctx, to: string | undefined, text: string, tab = 'review') => { if (to) c.w.lc.notices.unshift({ id: `N${++c.w.lc.seq}`, time: c.now, to, text, link: `/scheme-library?tab=${tab}` }); };
export function recommendTemplate(c: Ctx, id: string, reason: string) {
  const t = tplOf(c, id);
  if (tplLevel(t, c.w.schemes) === 'hq') fail('该模板已在总公司方案库');
  if (tplStatus(t) !== '已发布') fail('已发布的模板方可推荐至总公司方案库');
  if (lastPromotion(t)?.status === '待审核') fail('该模板已推荐，正在等待总公司审核');
  if (!canRecommend(c.w.lc, c.user, t)) fail('推荐至总公司方案库由模板来源机构的经办岗位办理');
  if (!reason?.trim()) fail('请填写推荐理由');
  const reviewers = promoteReviewersOf(t, c.w.lc);
  if (!reviewers.length) fail(`缺少在岗的总公司${t.channel ?? ''}渠道部门负责人，请补齐审核岗位后再推荐`);
  (t.promotions ??= []).push({ type: '推荐', status: '待审核', by: who(c), byId: c.user.id, at: c.now, reason: reason.trim() });
  note(t, c, `推荐至总公司方案库：${reason.trim()}`);
  reviewers.forEach((u) => notify(c, u.id, `${orgName(branchOf(tplOrg(t)))}推荐方案模板「${t.name}」至总公司方案库，请审核`));
  c.w.lc.logs.unshift({ time: c.now, user: who(c), action: '推荐模板至总公司方案库', target: t.name });
}
export function reviewPromotion(c: Ctx, id: string, pass: boolean, comment?: string) {
  const t = tplOf(c, id);
  const p = lastPromotion(t);
  if (!p || p.status !== '待审核') fail('该模板没有待审核的推荐');
  if (!canPromoteReview(c.user, t)) fail('推荐审核由总公司对口渠道部门负责人办理');
  if (pass && tplStatus(t) !== '已发布') fail('模板已停用，不能升入总公司方案库');
  if (!pass && !comment?.trim()) fail('不通过须填写审核意见');
  p.status = pass ? '通过' : '不通过';
  p.review = { by: who(c), at: c.now, comment: comment?.trim() || undefined };
  if (pass) t.level = 'hq';
  note(t, c, pass ? `推荐审核通过，升为总公司方案库模板（来源：${orgName(tplOrg(t))}）` : `推荐审核不通过，保留在本机构方案库：${comment?.trim()}`);
  notify(c, p.byId, pass ? `方案模板「${t.name}」已升为总公司方案库模板` : `方案模板「${t.name}」推荐至总公司方案库未通过：${comment?.trim()}`);
  c.w.lc.logs.unshift({ time: c.now, user: who(c), action: pass ? '模板推荐审核通过' : '模板推荐审核不通过', target: t.name });
}
export function adoptTemplate(c: Ctx, id: string, reason: string) {
  const t = tplOf(c, id);
  if (tplLevel(t, c.w.schemes) === 'hq') fail('该模板已在总公司方案库');
  if (tplStatus(t) !== '已发布') fail('已发布的模板方可采纳为总公司模板');
  if (lastPromotion(t)?.status === '待审核') fail('该模板已由来源机构推荐，请在推荐审核中办理');
  if (!canAdopt(c.w.lc, c.user, t)) fail('采纳为总公司模板由总公司对口渠道的经办岗位或部门负责人办理');
  if (!reason?.trim()) fail('请填写采纳说明');
  (t.promotions ??= []).push({ type: '采纳', status: '通过', by: who(c), byId: c.user.id, at: c.now, reason: reason.trim() });
  t.level = 'hq';
  note(t, c, `总公司采纳为总公司方案库模板（来源：${orgName(tplOrg(t))}）：${reason.trim()}`);
  USERS.filter((u) => u.role === 'deptHead' && u.orgId === branchOf(tplOrg(t)) && sameChannel(u, t)).forEach((u) => notify(c, u.id, `方案模板「${t.name}」已被总公司采纳为总公司方案库模板`, 'list'));
  c.w.lc.logs.unshift({ time: c.now, user: who(c), action: '采纳为总公司模板', target: t.name });
}

/* ---------- 引用 ---------- */
/** 按模板生成新方案草稿时的处理：清空须重填内容并登记待填事项，返回待填事项文字 */
export function applyTemplate(base: Scheme, t: Template): string[] {
  const todo: string[] = [];
  const add = (path: string, text: string) => { base.pending.push({ id: `p-tpl-${base.pending.length + 1}`, path, kind: 'business', text }); todo.push(text); };
  base.pending = [];
  base.source = undefined;
  Object.assign(base.basic, { budgetAmount: null, budgetUnlimited: false, budgetUnlimitedReason: undefined, budgetSplit: undefined });
  add('basic.budgetAmount', `引用模板「${t.name}」：预算金额未带入，请按本方案测算后填写。`);
  if (base.basic.targets.length) {
    base.basic.targets.forEach((tg) => { tg.value = { kind: 'single', value: null }; });
    add('basic.targets', `引用模板「${t.name}」：已保留目标指标，目标值请重新填写。`);
  }
  base.participants.orgScope = [];
  add('participants.orgScope', `引用模板「${t.name}」：适用机构与参加名单未带入，请按本机构范围重新选择。`);
  base.settlement.crossSchemePolicy = null;
  base.settlement.crossScheme = [];
  add('settlement.crossScheme', `引用模板「${t.name}」：与同期其他方案的关系未带入，请按本方案期间重新确认。`);
  if (!t.keepAmounts) base.rewards.forEach((r) => add(`rewards.${r.id}.standard`, `引用模板「${t.name}」：奖励项「${r.name}」的金额档位为源方案数值，请按本机构预算重新核定。`));
  return todo;
}
export function recordTemplateRef(c: Ctx, tplId: string, schemeId: string) {
  const t = tplOf(c, tplId);
  if (tplStatus(t) !== '已发布') fail('该模板尚未发布或已停用，不能引用');
  if (!tplUsableBy(t, c.user, c.w.schemes)) fail(isHQ(c.user) ? '该模板属于分公司的本机构方案库，采纳为总公司模板后方可引用' : '该模板属于其他机构的本机构方案库，不能引用');
  if (t.refs?.some((r) => r.schemeId === schemeId)) return;
  (t.refs ??= []).push({ schemeId, version: t.version ?? 1, by: who(c), at: c.now, orgId: c.user.orgId });
  t.uses = t.refs.length;
}
/** 方案引用的模板（方案档案、评价页显示来源） */
export const templateOfScheme = (lc: Pick<LCState, 'templates'>, schemeId: string) => lc.templates.find((t) => t.refs?.some((r) => r.schemeId === schemeId));

/** 模板的效果证据：入库时登记的取登记值；早期萃取未登记的，取源方案已通过的评价单 */
export function evidenceOf(lc: Pick<LCState, 'docs'>, t: Template): Template['evidence'] {
  if (t.evidence) return t.evidence;
  const d = lc.docs.find((x) => x.type === 'evaluate' && x.schemeIds[0] === t.fromSchemeId && x.status === 'approved');
  return d?.payload.metrics ? { rating: d.payload.rating, metrics: d.payload.metrics, docId: d.id } : undefined;
}

/* ---------- 引用后的评价回写与跨案例检验 ---------- */
export interface RefRow { version?: number; key: string; schemeId: string; scheme?: Scheme; by: string; at: string; orgId: string; state: string; rating?: string; m?: EvalMetrics; doc?: Doc }
export function refRows(lc: Pick<LCState, 'docs'>, schemes: Scheme[], t: Template): RefRow[] {
  return (t.refs ?? []).map((r, i) => {
    const scheme = schemes.find((s) => s.id === r.schemeId);
    const doc = lc.docs.find((d) => d.type === 'evaluate' && d.schemeIds[0] === r.schemeId && !['rejected', 'withdrawn', 'voided'].includes(d.status));
    const done = doc?.status === 'approved';
    const state = !scheme ? '方案已删除' : done ? '已评价' : doc?.status === 'approving' ? '评价审批中' : ({ draft: '配置中', reviewing: '立项审批中', approved: '已立项', running: '执行中', settling: '兑现中', settled: '待评价', terminated: '已终止', evaluated: '已评价', archived: '已归档' } as Record<string, string>)[scheme.status] ?? scheme.status;
    return { key: `${r.schemeId}-${i}`, version: r.version, schemeId: r.schemeId, scheme, by: r.by, at: r.at, orgId: r.orgId, state, rating: done ? doc?.payload.rating : undefined, m: done ? doc?.payload.metrics : undefined, doc };
  });
}
export interface Verification { uses: number; evaluated: number; good: number; avgTargetRate: number | null; ratingText: string; state: '已通过跨案例检验' | '检验中' | '待检验'; text: string }
/** 跨案例检验：引用方案中评价为良好及以上的达到 verifyGood 个，即视为通过 */
export function verification(lc: Pick<LCState, 'docs'>, schemes: Scheme[], t: Template): Verification {
  const rows = refRows(lc, schemes, t);
  const ev = rows.filter((r) => r.rating);
  const good = ev.filter((r) => LIB_RULE.ratings.includes(r.rating!)).length;
  const rates = ev.map((r) => r.m?.targetRate).filter((v): v is number => v != null);
  const dist = ['优秀', '良好', '一般', '较差'].map((k) => [k, ev.filter((r) => r.rating === k).length] as const).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join('、');
  const state: Verification['state'] = good >= LIB_RULE.verifyGood ? '已通过跨案例检验' : rows.length ? '检验中' : '待检验';
  const pending = rows.filter((r) => r.state === '评价审批中').length;
  return { uses: rows.length, evaluated: ev.length, good, avgTargetRate: rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null, ratingText: dist || '—', state,
    text: !rows.length ? '尚无方案引用' : `引用 ${rows.length} 次，已评价 ${ev.length} 个${dist ? `（${dist}）` : ''}${pending ? `，评价审批中 ${pending} 个` : ''}；良好及以上 ${good} 个，满 ${LIB_RULE.verifyGood} 个通过检验` };
}

/* ---------- 初始数据：已发布模板、待审核模板、引用记录，并补齐评价单的结构化内容 ---------- */
export function seedSchemeLibrary(w: World, today: string) {
  const lc = w.lc;
  const u = (id: string) => label(USERS.find((x) => x.id === id)!);
  // 评价单：系统建议等级、存在问题、后续建议、是否推荐入库
  lc.docs.filter((d) => d.type === 'evaluate' && d.payload.metrics).forEach((d) => {
    const s = w.schemes.find((x) => x.id === d.schemeIds[0]); const rt = lc.runtimes.find((r) => r.schemeId === d.schemeIds[0]);
    if (!s || !rt) return;
    const p = d.payload; const m = p.metrics!;
    p.sysRating ??= suggestRating(m).rating;
    p.followUp ??= suggestFollowUp(p.rating);
    p.problems ??= draftText(evalAnalysis(lc, w.schemes, s, rt, m, today, d.createdAt), m).problems;
    p.recommend ??= candidateCheck(rt, { ...d, status: 'approved' }).ok;
  });
  const evidence = (sid: string): Template['evidence'] => { const d = lc.docs.find((x) => x.type === 'evaluate' && x.schemeIds[0] === sid && x.status === 'approved'); return d?.payload.metrics ? { rating: d.payload.rating, metrics: d.payload.metrics, docId: d.id } : undefined; };
  const has = (sid: string) => w.schemes.some((s) => s.id === sid);
  const refs = (list: [string, string, string, string][]) => list.filter(([sid]) => has(sid)).map(([schemeId, uid, at, orgId]) => ({ schemeId, by: u(uid), at, orgId }));
  const make = (id: string, sid: string, x: Partial<Template> & Pick<Template, 'name' | 'scene' | 'highlights' | 'by' | 'at'>): Template | undefined => {
    const s = w.schemes.find((v) => v.id === sid);
    if (!s || s.status !== 'evaluated' || lc.templates.some((t) => t.fromSchemeId === sid)) return undefined;
    return { id, fromSchemeId: sid, subCategory: s.basic.subCategory, uses: x.refs?.length ?? 0, status: '已发布', version: 1, level: branchOf(s.basic.orgId) === 'HQ' ? 'hq' : 'org', orgId: s.basic.orgId, channel: s.basic.channel, channels: [s.basic.channel], orgTypes: ['分公司', '中支'], keepAmounts: false, evidence: evidence(sid), refs: [], favorites: [], ...x };
  };
  // 已有模板（新人三鑫津贴）：补齐方案库字段并发布
  const t0 = lc.templates.find((t) => t.fromSchemeId === 'S-HB-12');
  if (t0) {
    const r = refs([['S-HB-23', 'u-hb-1', '2026-11-26 09:20', 'HB']]);
    Object.assign(t0, { status: '已发布', version: 1, channels: ['个险'], orgTypes: ['分公司', '中支'], keepAmounts: true, evidence: evidence('S-HB-12'), refs: r, uses: r.length, favorites: ['HB'],
      cautions: '逐月连续达标的前提关系不要拆开；与新人学习津贴同期执行时须登记“不重复享受”。',
      review: { by: u('u-hb-2'), at: '2026-08-31 16:10', result: '通过', comment: '结构清晰，可供各中支新人政策引用。' },
      level: 'org',
      promotions: [{ type: '推荐', status: '待审核', by: u('u-hb-1'), byId: 'u-hb-1', at: '2026-11-27 10:15', reason: '新人前三个月逐月递进的津贴结构在湖北 7 月方案中验证有效，目标达成率 96.0%，新人留存改善明显，建议供各分公司新人政策引用。' }],
      history: [{ version: 1, at: t0.at, by: t0.by, note: '萃取并提交入库审核' }, { version: 1, at: '2026-08-31 16:10', by: u('u-hb-2'), note: '入库审核通过，发布' },
        { version: 1, at: '2026-11-27 10:15', by: u('u-hb-1'), note: '推荐至总公司方案库：新人前三个月逐月递进的津贴结构在湖北 7 月方案中验证有效，目标达成率 96.0%，新人留存改善明显，建议供各分公司新人政策引用。' }] } satisfies Partial<Template>);
    promoteReviewersOf(t0, lc).forEach((x) => lc.notices.unshift({ id: `N${++lc.seq}`, time: '2026-11-27 10:15', to: x.id, text: `湖北分公司推荐方案模板「${t0.name}」至总公司方案库，请审核`, link: '/scheme-library?tab=review' }));
  }
  const zj = make('T-ZJ-12', 'S-ZJ-12', { name: '主管带动绩优人力达标奖励模板', by: u('u-zj-1'), at: '2026-02-10 10:30',
    scene: '主管育成与架构留存：以主管本人达标为前提，考核直辖组、所辖团队的绩优人力，按月兑现',
    highlights: '按条件分档、多档同时满足时择高；主管本人业绩是获奖前提，团队绩优人力数量决定档位',
    cautions: '绩优标准、团队业绩门槛须按本机构人力规模重新核定；按报送名单参加的，引用后须重新导入名单。',
    refs: refs([['S-HB-13', 'u-hb-1', '2026-06-25 09:40', 'HB'], ['S-HB-21', 'u-hb-1', '2026-09-23 09:30', 'HB']]), favorites: ['HB', 'ZJ-LS'],
    review: { by: u('u-zj-2'), at: '2026-02-12 15:00', result: '通过', comment: '达成与投入匹配，同意入库。' },
    // 由浙江丽水推荐、总公司审核通过后升为总公司方案库模板
    level: 'hq',
    promotions: [{ type: '推荐', status: '通过', by: u('u-zj-1'), byId: 'u-zj-1', at: '2026-03-02 09:30', reason: '主管本人达标作前提、团队绩优人力定档的结构不依赖本地产品，适合各机构主管育成类政策引用。', review: { by: u('u-hq-2'), at: '2026-03-05 14:20', comment: '结构通用，同意升为总公司方案库模板。' } }],
    history: [{ version: 1, at: '2026-02-10 10:30', by: u('u-zj-1'), note: '萃取并提交入库审核' }, { version: 1, at: '2026-02-12 15:00', by: u('u-zj-2'), note: '入库审核通过，发布' },
      { version: 1, at: '2026-03-02 09:30', by: u('u-zj-1'), note: '推荐至总公司方案库：主管本人达标作前提、团队绩优人力定档的结构不依赖本地产品，适合各机构主管育成类政策引用。' },
      { version: 1, at: '2026-03-05 14:20', by: u('u-hq-2'), note: '推荐审核通过，升为总公司方案库模板（来源：丽水中心支公司）' }] });
  const dj = make('T-HB-02', 'S-HB-02', { name: '主力产品大单逐单分档奖励模板', by: u('u-hb-1'), at: '2026-03-18 14:00',
    scene: '开门红、首爆等阶段性业务推动，引导主力产品大单与件均保费提升',
    highlights: '按单件期交保费分档、整档适用，每张保单分别落档；与累计类奖励可重复享受',
    cautions: '档位门槛与奖励金额须结合当期主力产品件均重新测算；总公司、分公司出资比例按当期政策填写。',
    refs: refs([['S-HB-32', 'u-hb-1', '2026-11-05 09:10', 'HB']]), favorites: ['HB'],
    review: { by: u('u-hb-2'), at: '2026-03-20 11:20', result: '通过', comment: '同意入库，供各中支开门红方案引用。' },
    // 总公司主动采纳为总公司方案库模板
    level: 'hq',
    promotions: [{ type: '采纳', status: '通过', by: u('u-hq-2'), byId: 'u-hq-2', at: '2026-04-08 10:40', reason: '逐单分档、整档适用的结构清晰，纳入总公司方案库供各分公司开门红方案引用。' }],
    history: [{ version: 1, at: '2026-03-18 14:00', by: u('u-hb-1'), note: '萃取并提交入库审核' }, { version: 1, at: '2026-03-20 11:20', by: u('u-hb-2'), note: '入库审核通过，发布' },
      { version: 1, at: '2026-04-08 10:40', by: u('u-hq-2'), note: '总公司采纳为总公司方案库模板（来源：湖北分公司）：逐单分档、整档适用的结构清晰，纳入总公司方案库供各分公司开门红方案引用。' }] });
  // 机构费用政策奖（S-HB-04）已评价、达到入库条件，留作入库候选
  [dj, zj].forEach((t) => { if (t) { t.uses = t.refs?.length ?? 0; lc.templates.unshift(t); } });

  // 往年已归档方案萃取的本机构模板：源方案只作为规则结构的来源，不进入方案台账
  const past = (fromId: string, id: string, x: { name: string; code: string; orgId: string; start: string; end: string; budget: number; by: string; at: string }): Scheme | undefined => {
    const from = w.schemes.find((v) => v.id === fromId);
    if (!from || w.schemes.some((v) => v.id === id)) return undefined;
    const s = structuredClone(from);
    prefillCopiedDates(s, makeDateShifter({ start: s.basic.periodStart, end: s.basic.periodEnd }, { start: x.start, end: x.end }));
    delete s.copyReview; delete s.change; delete s.copyScope;
    Object.assign(s, { id, code: x.code, status: 'archived', version: 1, updatedAt: x.at, updatedBy: x.by, pending: [], source: undefined });
    Object.assign(s.basic, { name: x.name, orgId: x.orgId, initiatorLevel: '分公司', periodStart: x.start, periodEnd: x.end, budgetAmount: x.budget });
    s.participants.orgScope = [];
    // 口径内容已随引用写入指标本身；不保留对指标中心的引用关系，指标的引用方案统计不受影响
    s.measures.forEach((m) => { delete m.ref; });
    w.schemes.push(s);
    return s;
  };
  const baseM = lc.templates.find((t) => t.evidence)?.evidence?.metrics;
  const metrics = (x: { estimate: number; cost: number; label: string; output: number; target: number; people: number; reach: number }): Template['evidence'] => (baseM ? { rating: '良好', metrics: { ...baseM, estimate: x.estimate, cost: x.cost, gross: x.cost, clawed: 0, budgetRate: x.cost / x.estimate, outputLabel: x.label, outputUnit: '元', output: x.output, targetLabel: x.label, target: x.target, outputTarget: x.target, actual: x.output, targetRate: x.output / x.target, roi: x.output / x.cost, intensity: x.cost / x.output, people: x.people, reach: x.reach, roiShown: true, unitCost: null } } : undefined);
  const hbPast = past('S-HB-01', 'S-HB-2501', { name: '2025年1月开门红·荣耀累计奖', code: 'ZF-HB-202501-01', orgId: 'HB', start: '2024-11-21', end: '2025-01-03', budget: 21500000, by: u('u-hb-1'), at: '2025-03-28 16:00' });
  if (hbPast && !lc.templates.some((t) => t.id === 'T-HB-2501')) lc.templates.push({ id: 'T-HB-2501', name: '个人累计期交保费分档奖励模板', fromSchemeId: hbPast.id, subCategory: hbPast.basic.subCategory, by: u('u-hb-1'), at: '2026-01-12 10:20', uses: 0,
    scene: '开门红、季度冲刺等阶段性业务推动：按个人在活动期内累计的首年期交保费分档奖励，拉动绩优人力持续出单',
    highlights: '按个人累计首年期交保费分档，达到高一档按高档标准兑现；与逐单类奖励可重复享受',
    cautions: '累计门槛与各档奖励金额按湖北人力结构设定，其他期次引用须结合当期目标重新测算；跨年度统计期须核对承保与回执口径。',
    status: '已发布', version: 1, level: 'org', orgId: 'HB', channel: hbPast.basic.channel, channels: [hbPast.basic.channel], orgTypes: ['分公司', '中支'], keepAmounts: false, refs: [], favorites: [],
    evidence: metrics({ estimate: 21500000, cost: 20210000, label: '1月期交保费', output: 486300000, target: 480000000, people: 2310, reach: 1562 }),
    review: { by: u('u-hb-2'), at: '2026-01-14 09:30', result: '通过', comment: '同意入库。' },
    promotions: [{ type: '推荐', status: '不通过', by: u('u-hb-1'), byId: 'u-hb-1', at: '2026-04-15 15:10', reason: '累计分档结构连续两年在湖北开门红使用，建议纳入总公司方案库。', review: { by: u('u-hq-2'), at: '2026-04-20 11:00', comment: '档位门槛与湖北人力结构绑定较深，其他机构直接引用的适配性不足；请补充一个期次的引用评价后再推荐。' } }],
    history: [{ version: 1, at: '2026-01-12 10:20', by: u('u-hb-1'), note: '萃取并提交入库审核' }, { version: 1, at: '2026-01-14 09:30', by: u('u-hb-2'), note: '入库审核通过，发布' },
      { version: 1, at: '2026-04-15 15:10', by: u('u-hb-1'), note: '推荐至总公司方案库：累计分档结构连续两年在湖北开门红使用，建议纳入总公司方案库。' },
      { version: 1, at: '2026-04-20 11:00', by: u('u-hq-2'), note: '推荐审核不通过，保留在本机构方案库：档位门槛与湖北人力结构绑定较深，其他机构直接引用的适配性不足；请补充一个期次的引用评价后再推荐。' }] });
  const hebPast = past('S-ZJ-02', 'S-HEB-2510', { name: '河北银代2025年10月·期交产品业务奖励方案', code: 'ZF-HEB-202510-01', orgId: HEBEI_ORG, start: '2025-10-01', end: '2025-10-31', budget: 600000, by: u('u-hebei-handler'), at: '2025-12-20 15:30' });
  if (hebPast && !lc.templates.some((t) => t.id === 'T-HEB-2510')) lc.templates.push({ id: 'T-HEB-2510', name: '银代期交产品分产品业务奖励模板', fromSchemeId: hebPast.id, subCategory: hebPast.basic.subCategory, by: u('u-hebei-handler'), at: '2026-02-03 14:10', uses: 0,
    scene: '银代渠道月度期交业务推动：按产品分别设定奖励标准，引导网点销售重点期交产品',
    highlights: '每款产品单独一个奖励项，按该产品期交保费的约定比例奖励；各产品之间可重复享受',
    cautions: '产品清单与奖励比例须按当期在售产品和费用政策重新核定。',
    status: '已发布', version: 1, level: 'org', orgId: HEBEI_ORG, channel: hebPast.basic.channel, channels: [hebPast.basic.channel], orgTypes: ['分公司', '中支'], keepAmounts: false, refs: [], favorites: [HEBEI_ORG],
    evidence: metrics({ estimate: 600000, cost: 552000, label: '10月银代期交保费', output: 38640000, target: 36000000, people: 420, reach: 268 }),
    review: { by: u('u-hebei-deptHead'), at: '2026-02-05 10:00', result: '通过', comment: '同意入库，供各中支银代月度方案引用。' },
    history: [{ version: 1, at: '2026-02-03 14:10', by: u('u-hebei-handler'), note: '萃取并提交入库审核' }, { version: 1, at: '2026-02-05 10:00', by: u('u-hebei-deptHead'), note: '入库审核通过，发布' }] });
}
