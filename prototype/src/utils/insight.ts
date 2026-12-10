import { executionRoi, executionRule } from './executionRules';
/** 待办与预警：由当前数据即时计算，不单独存储 */
import { canReview } from './indicatorLib';
import type { Scheme } from '@/types/scheme';
import type { LCState, User } from '@/types/lifecycle';
import { accrualState, busyDocs, duePeriods, isBusy } from './engine';
import { DOC_NAME, balanceOf, canOperate, canSeeOrg, costAt, dayNum, execOf, inOrg, pct, poolName, yuan } from './lc';

export interface Todo { key: string; kind: '待审批' | '待提交' | '已退回' | '待发起' | '待推送' | '待办理'; title: string; desc: string; link: string; time?: string }
export interface Alert { key: string; level: 'high' | 'mid'; kind: '预算' | '执行' | '兑现' | '审批' | '评价'; title: string; desc: string; link: string; schemeId?: string }

const can = (lc: LCState, u: User, p: string) => lc.settings.perms[u.role]?.includes(p) ?? false;
const own = (u: User, s: Scheme) => canOperate(u, s.basic.orgId, s.basic.channel);
const sees = (u: User, s: Scheme) => inOrg(u.orgId, s.basic.orgId) && (!u.channel || u.channel === s.basic.channel);

export function todosOf(lc: LCState, schemes: Scheme[], u: User, today: string): Todo[] {
  const out: Todo[] = [];
  const name = (id: string) => schemes.find((s) => s.id === id)?.basic.name ?? '';
  lc.docs.forEach((d) => {
    if (d.status === 'approving' && d.steps.find((s) => s.status === 'current')?.userId === u.id) out.push({ key: `a-${d.id}`, kind: '待审批', title: `${DOC_NAME[d.type]}｜${d.title}`, desc: `${d.no}　金额 ${yuan(d.amount)} 元　当前环节：${d.steps.find((s) => s.status === 'current')!.name}`, link: `/docs/${d.id}`, time: d.submittedAt });
    if (d.createdBy === u.id && d.status === 'draft') out.push({ key: `d-${d.id}`, kind: '待提交', title: `${DOC_NAME[d.type]}｜${d.title}`, desc: `${d.no}　已生成，待核对后提交`, link: `/docs/${d.id}`, time: d.createdAt });
    if (d.createdBy === u.id && d.status === 'rejected' && isBusy(d)) out.push({ key: `r-${d.id}`, kind: '已退回', title: `${DOC_NAME[d.type]}｜${d.title}`, desc: `${d.no}　退回意见：${d.steps.find((s) => s.status === 'rejected')?.comment ?? ''}　可修改后重新提交或作废`, link: `/docs/${d.id}`, time: d.finishedAt });
    if (d.createdBy === u.id && d.status === 'withdrawn' && isBusy(d)) out.push({ key: `w-${d.id}`, kind: '待提交', title: `${DOC_NAME[d.type]}｜${d.title}`, desc: `${d.no}　已撤回，可修改后重新提交或作废`, link: `/docs/${d.id}`, time: d.finishedAt });
  });
  lc.indicators.filter((x) => canReview(lc, x, u)).forEach((x) => out.push({ key: `ci-${x.id}`, kind: '待审批', title: `指标下发复核｜${x.name}`, desc: `v${x.version}　申请下发全辖，复核通过后各机构可引用`, link: '/library/custom', time: x.review?.time ?? x.updatedAt }));
  const mine = schemes.filter((s) => s.status !== 'archived' && own(u, s) && lc.runtimes.some((r) => r.schemeId === s.id));
  if (can(lc, u, 'settle.create')) mine.forEach((s) => duePeriods(lc, s, today).filter((p) => !p.blocked).forEach((p) => out.push({ key: `s-${s.id}-${p.label}`, kind: '待发起', title: `兑现｜${s.basic.name}`, desc: `${p.label} 统计期已于 ${p.end} 结束，待生成兑现单`, link: `/archive/${s.id}?tab=settle`, time: p.end })));
  if (can(lc, u, 'accrual.create')) {
    // 预提由财务审核岗按渠道办理：到月末（25 日起）或存在未办理的以前月份时提示
    const month = today.slice(0, 7);
    const chs = [...new Set(schemes.filter((s) => s.status !== 'archived' && inOrg(u.orgId, s.basic.orgId) && canOperate(u, s.basic.orgId, s.basic.channel) && lc.runtimes.some((r) => r.schemeId === s.id && (r.accrued > 0 || ['running', 'settling'].includes(s.status)))).map((s) => s.basic.channel))];
    chs.forEach((ch) => {
      const st = accrualState(lc, schemes, u, ch, today);
      if (st.busy || !st.next) return;
      if (st.next < month || Number(today.slice(8)) >= 25) out.push({ key: `acc-${ch}-${st.next}`, kind: '待发起', title: `预提｜${st.next.slice(0, 4)}年${Number(st.next.slice(5))}月月末预提（${ch}）`, desc: `对${ch}渠道全部在期方案按权责发生制预提，系统先行计算，可逐行调整并填写原因`, link: '/accrual', time: today });
    });
  }
  if (can(lc, u, 'eval.create')) mine.filter((s) => ['settled', 'terminated'].includes(s.status) && !lc.docs.some((d) => d.type === 'evaluate' && d.schemeIds[0] === s.id && d.status !== 'voided')).forEach((s) => out.push({ key: `e-${s.id}`, kind: '待发起', title: `评价｜${s.basic.name}`, desc: `方案已${s.status === 'settled' ? '结清' : '终止'}，待开展方案评价`, link: `/archive/${s.id}?tab=eval` }));
  // 变更单批准的变更后预算尚未落实到现行预算时，提示办理预算追加或调减
  if (can(lc, u, 'budget.adjust')) mine.forEach((s) => { const rt = lc.runtimes.find((r) => r.schemeId === s.id)!; if (['running', 'settling', 'approved'].includes(s.status) && rt.targetBudget != null && rt.estimate != null && rt.targetBudget !== rt.estimate && !busyDocs(lc, s.id, 'adjust').length) out.push({ key: `adj-${s.id}`, kind: '待办理', title: `预算调整｜${name(s.id)}`, desc: `变更单批准的变更后预算 ${yuan(rt.targetBudget)} 元，现行预算 ${yuan(rt.estimate)} 元，需办理预算${rt.targetBudget > rt.estimate ? '追加' : '调减'} ${yuan(Math.abs(rt.targetBudget - rt.estimate))} 元`, link: `/archive/${s.id}?tab=budget` }); });
  if (can(lc, u, 'settle.push')) {
    const n = lc.docs.filter((d) => (d.type === 'settle' || d.type === 'clawback') && d.status === 'approved' && d.payload.pay === 'pending' && canOperate(u, d.orgId, d.channel)).length;
    if (n) out.push({ key: 'push', kind: '待推送', title: `发放批次｜${n} 张已审定单据待推送佣金系统`, desc: '按渠道分批、按人合并后推送，推送后完成兑现核销', link: '/settlement?tab=batch' });
    lc.batches.filter((b) => b.status === '已推送' && canOperate(u, b.orgId)).forEach((b) => out.push({ key: `b-${b.id}`, kind: '待办理', title: `发放批次｜${b.no} 待同步佣金系统回执`, desc: `推送金额 ${yuan(b.amount)} 元`, link: '/settlement?tab=batch', time: b.time }));
  }
  return out;
}

export function alertsOf(lc: LCState, schemes: Scheme[], u: User, today: string): Alert[] {
  const out: Alert[] = [];
  const cfg = lc.settings.alert;
  const year = Number(today.slice(0, 4));
  lc.pools.filter((p) => p.year >= year && canSeeOrg(u, p.orgId, p.channel)).forEach((p) => {
    const b = balanceOf(lc, p.id);
    if (b.total > 0 && b.available / b.total < cfg.poolLow) out.push({ key: `p-${p.id}`, level: 'high', kind: '预算', title: '预算池可用余额不足', desc: `${poolName(p)}：可用余额 ${yuan(b.available)} 元，占额度 ${pct(b.available / b.total)}`, link: `/budget/pools/${p.id}` });
  });
  schemes.filter((s) => s.status !== 'archived' && sees(u, s)).forEach((s) => {
    const rt = lc.runtimes.find((r) => r.schemeId === s.id);
    if (!rt) return;
    if (['running', 'settling'].includes(s.status) && rt.kind === 'rule') {
      const e = execOf(s, rt, today);
      const full = costAt(s, rt, s.basic.periodEnd!);
      if (full > rt.occupied) out.push({ key: `o-${s.id}`, level: 'high', kind: '执行', title: '全期应兑预计超出预算占用', desc: `${s.basic.name}：按当前进度全期应兑约 ${yuan(full)} 元，预算占用 ${yuan(rt.occupied)} 元`, link: `/archive/${s.id}?tab=exec`, schemeId: s.id });
      else if (e.costRate - e.timeRate > executionRule(lc, rt).costAhead) out.push({ key: `c-${s.id}`, level: 'mid', kind: '执行', title: '投入进度超前', desc: `${s.basic.name}：投入进度 ${pct(e.costRate)}，时间进度 ${pct(e.timeRate)}`, link: `/archive/${s.id}?tab=exec`, schemeId: s.id });
      if (e.targetRate != null && e.timeRate > 0.2 && e.timeRate - e.targetRate > executionRule(lc, rt).targetLag) out.push({ key: `t-${s.id}`, level: 'mid', kind: '执行', title: '目标达成进度滞后', desc: `${s.basic.name}：${e.targetLabel}达成 ${pct(e.targetRate)}，时间进度 ${pct(e.timeRate)}`, link: `/archive/${s.id}?tab=exec`, schemeId: s.id });
      const roi = executionRoi(lc, s, rt, today);
      if (roi.deviation != null && roi.deviation < -roi.threshold) out.push({ key: `roi-${s.id}`, level: 'mid', kind: '执行', title: '投产比偏离', desc: `${s.basic.name}：实际投产比 ${roi.actual!.toFixed(2)}，基准 ${roi.baseline}，偏离 ${pct(roi.deviation)}（规则 v${roi.version}）`, link: `/archive/${s.id}?tab=exec&section=r`, schemeId: s.id });

      duePeriods(lc, s, today).filter((p) => !p.blocked && dayNum(today) - dayNum(p.end) > 10).forEach((p) => out.push({ key: `d-${s.id}-${p.label}`, level: 'mid', kind: '兑现', title: '兑现超期未发起', desc: `${s.basic.name}：${p.label} 统计期已结束 ${dayNum(today) - dayNum(p.end)} 天`, link: `/archive/${s.id}?tab=settle`, schemeId: s.id }));
    }
    if (s.status === 'settled') {
      const last = rt.events[rt.events.length - 1]?.time ?? today;
      const fin = [...rt.events].reverse().find((x) => x.text.startsWith('全部兑现完毕'))?.time ?? last;
      if (dayNum(today) - dayNum(fin) > cfg.evalDays && !lc.docs.some((d) => d.type === 'evaluate' && d.schemeIds[0] === s.id && d.status !== 'voided')) out.push({ key: `e-${s.id}`, level: 'mid', kind: '评价', title: '结清后超期未评价', desc: `${s.basic.name}：已结清 ${dayNum(today) - dayNum(fin)} 天，超过评价时限（${cfg.evalDays} 天）${dayNum(today) - dayNum(fin) - cfg.evalDays} 天`, link: `/archive/${s.id}?tab=eval`, schemeId: s.id });
    }
  });
  lc.docs.filter((d) => d.status === 'approving' && canSeeOrg(u, d.orgId, d.channel)).forEach((d) => {
    const i = d.steps.findIndex((s) => s.status === 'current');
    const since = i > 0 ? d.steps[i - 1].time! : d.submittedAt!;
    const days = dayNum(today) - dayNum(since);
    if (days > cfg.approvalDays) out.push({ key: `w-${d.id}`, level: 'mid', kind: '审批', title: '审批停留超时', desc: `${DOC_NAME[d.type]} ${d.no}「${d.title}」在“${d.steps[i].name}”已停留 ${days} 天`, link: `/docs/${d.id}` });
  });
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'high' ? -1 : 1));
}
