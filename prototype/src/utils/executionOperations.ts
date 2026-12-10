import type { Runtime } from '@/types/lifecycle';
import { activeUsers } from './effectiveUsers';
import { BizError, type Ctx } from './engine';
import { canOperate, inOrg, scopeOrgs } from './lc';
import { flatOrgs, orgName } from '@/mock/library';
import { hasPerm } from './guard';

export function saveExecutionRule(c: Ctx, schemeId: string, values: Pick<NonNullable<Runtime['executionRule']>, 'costAhead' | 'targetLag' | 'roiThreshold' | 'roiBaseline'>) {
  const s = c.w.schemes.find(x => x.id === schemeId), rt = c.w.lc.runtimes.find(x => x.schemeId === schemeId);
  if (!s || !rt) throw new BizError('方案不存在');
  if (!(hasPerm(c.w.lc, c.user, 'sys.manage') || (canOperate(c.user, s.basic.orgId, s.basic.channel) && ['handler', 'finance'].includes(c.user.role)))) throw new BizError('无权维护本方案预警规则');
  if ([values.costAhead, values.targetLag, values.roiThreshold].some(x => !Number.isFinite(x) || x < 0 || x > 1) || (values.roiBaseline != null && (!Number.isFinite(values.roiBaseline) || values.roiBaseline <= 0))) throw new BizError('阈值须为 0—100%，投产比基准须大于零');
  if (rt.executionRule) (rt.ruleHistory ??= []).push(structuredClone(rt.executionRule));
  rt.executionRule = { ...values, version: (rt.executionRule?.version ?? 0) + 1, effectiveAt: c.now, by: c.user.name };
  c.w.lc.logs.unshift({ time: c.now, user: c.user.name, action: '修改方案预警规则', target: `${s.basic.name} v${rt.executionRule.version}` });
}

export function publishExecution(c: Ctx, schemeId: string, retry = false) {
  const s = c.w.schemes.find(x => x.id === schemeId), rt = c.w.lc.runtimes.find(x => x.schemeId === schemeId);
  if (!s || !rt || !rt.versions.some(v => v.version === s.version) || !['approved', 'running', 'settling'].includes(s.status)) throw new BizError('仅已审批且未结清的方案版本可以发布');
  if (!canOperate(c.user, s.basic.orgId, s.basic.channel) || !hasPerm(c.w.lc, c.user, 'plan.change')) throw new BizError('请联系本机构方案经办岗发布');
  const users = activeUsers(c.w.lc);
  const targets = scopeOrgs(s).map(name => flatOrgs.find(o => o.name === name && inOrg(s.basic.orgId, o.id))?.id).filter((x): x is string => !!x);
  if (!targets.includes(s.basic.orgId)) targets.unshift(s.basic.orgId);
  rt.deliveries ??= [];
  for (const orgId of targets) {
    let row = rt.deliveries.find(x => x.version === s.version && x.orgId === orgId);
    if (row?.status === '已送达' || (row && !retry)) continue;
    const recipients = users.filter(u => u.role !== 'admin' && u.orgId === orgId && (!u.channel || u.channel === s.basic.channel)).map(u => u.id);
    if (!row) { row = { id: `PUB${++c.w.lc.seq}`, version: s.version, orgId, channel: s.basic.channel, at: c.now, by: c.user.name, status: '失败', recipients: [] }; rt.deliveries.push(row); }
    Object.assign(row, { at: c.now, recipients, status: recipients.length ? '已送达' : '失败', reason: recipients.length ? undefined : '未找到本范围在岗接收人' });
    recipients.forEach(to => { if (!c.w.lc.notices.some(n => n.id === `${row!.id}-${to}`)) c.w.lc.notices.unshift({ id: `${row!.id}-${to}`, time: c.now, to, text: `方案发布：${s.basic.name} v${s.version}｜${orgName(orgId)}`, link: `/archive/${s.id}?tab=rules` }); });
  }
  rt.publishedAt ??= c.now;
  rt.events.push({ time: c.now, text: `${retry ? '重试失败送达' : '发布执行任务'} v${s.version}`, user: c.user.name });
  return rt.deliveries.filter(x => x.version === s.version);
}

export function retryAccrualTarget(c: Ctx, docId: string, target: 'SAP' | '财务数据集市') {
  const doc = c.w.lc.docs.find(x => x.id === docId);
  if (!doc || doc.type !== 'accrual' || doc.status !== 'approved') throw new BizError('仅已审定预提单可推送');
  if (c.user.role !== 'finance' || !canOperate(c.user, doc.orgId, doc.channel)) throw new BizError('仅本机构财务审核岗可推送');
  const existing = c.w.lc.ifaces.find(x => x.docId === docId && x.system === target && ['月度预提', '临时预提', '预提明细'].includes(x.biz));
  if (existing?.status === '成功') return existing.id;
  if (target === '财务数据集市' && !doc.payload.accrualDetails?.length) throw new BizError('历史批次未留存到人事单快照，不能以当前数据补造明细');
  if (doc.payload.accrualDetails && Math.abs(doc.payload.accrualDetails.reduce((n, r) => n + r.amount, 0) - doc.amount) >= .01) throw new BizError('明细与单据金额不一致，请先核对后再推送');
  const id = existing?.id ?? `IF${++c.w.lc.seq}`;
  if (target === 'SAP') doc.payload.voucher ??= `SAP${doc.payload.month?.replace('-', '')}${c.w.lc.seq}`;
  const row = { id, time: c.now, system: target, direction: '推送' as const, biz: target === 'SAP' ? doc.payload.accrualKind === 'temporary' ? '临时预提' : '月度预提' : '预提明细', ref: doc.no, docId, amount: doc.amount, summary: `${doc.title}｜${doc.payload.accrualDetails?.length ?? 0} 条明细`, status: '成功' as const, receipt: target === 'SAP' ? `凭证号 ${doc.payload.voucher}` : `批次 ${doc.id}，明细与汇总校验一致` };
  if (existing) Object.assign(existing, row); else c.w.lc.ifaces.unshift(row);
  doc.log.push({ time: c.now, user: c.user.name, action: '预提推送', comment: `${target}：${row.receipt}` });
  return id;
}
