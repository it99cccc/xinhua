import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSeed, TODAY } from '@/mock/lifecycle';
import { USERS } from '@/mock/users';
import { act, genAccrual, setAccrualLine, submitDraft, type World } from '@/utils/engine';
import { executionHref, safeExecutionReturn } from '@/utils/executionNavigation';
import { executionAt, executionBoard, executionDate } from '@/utils/executionView';
import { executionRoi } from '@/utils/executionRules';
import { publishExecution, retryAccrualTarget, saveExecutionRule } from '@/utils/executionOperations';
import { ackAlert, alertViews, boardOf, monitorAlerts, needScan, scanAlerts } from '@/utils/monitor';
import { facts, scopeFacts } from '@/utils/analysis';
import { execOf } from '@/utils/lc';

const user = (id: string) => USERS.find(u => u.id === id)!;
const ctx = (w: World, id = 'u-hb-3', date = TODAY) => ({ w, user: user(id), now: `${date} 16:00` });
const money = (n: number) => Math.round(n * 100);
function freshAccrual() {
  const w = buildSeed();
  w.lc.docs = w.lc.docs.filter(d => !(d.type === 'accrual' && d.orgId === 'HB' && d.channel === '个险' && d.payload.month === '2026-11'));
  return w;
}
function approve(w: World, id: string) {
  const d = w.lc.docs.find(d => d.id === id)!;
  submitDraft(ctx(w), id, '回归核对', { confirmZero: true });
  for (let n = 0; d.status === 'approving' && n < 10; n++) act(ctx(w, d.steps.find(s => s.status === 'current')!.userId), id, 'approve', '同意');
  assert.equal(d.status, 'approved');
  return d;
}

test('执行路由保留机构、期间、排序、页码并返回定位，拒绝外部返回地址', () => {
  const original = new URLSearchParams('scheme=S-HB-31&org=HB-WH&channel=个险&asOf=2026-11-20&sort=due&page=3&onlyAlert=1');
  const url = new URL(executionHref('S-HB-31', original, 'r', 'AL-1'), 'http://localhost');
  assert.equal(url.pathname, '/archive/S-HB-31');
  assert.equal(url.searchParams.get('section'), 'r');
  assert.equal(url.searchParams.get('rec'), 'AL-1');
  assert.equal(url.searchParams.get('org'), 'HB-WH');
  const back = new URL(safeExecutionReturn(url.searchParams.get('returnTo')), 'http://localhost');
  for (const key of ['org', 'channel', 'asOf', 'sort', 'page', 'onlyAlert']) assert.equal(back.searchParams.get(key), original.get(key));
  assert.equal(back.searchParams.get('focus'), 'S-HB-31');
  assert.equal(back.searchParams.has('scheme'), false);
  for (const invalid of ['https://example.com', '//example.com', '/monitor\\evil', '/docs/secret']) assert.equal(safeExecutionReturn(invalid), '/monitor');
  assert.equal(executionDate('2026-02-31', TODAY), TODAY);
  assert.equal(executionDate('2027-01-01', TODAY), TODAY);
});

test('全局与子方案使用一致机构金额和目标口径，空范围不显示全方案数据', () => {
  const w = buildSeed(), s = w.schemes.find(s => s.id === 'S-HB-31')!, rt = w.lc.runtimes.find(r => r.schemeId === s.id)!;
  const detail = boardOf(w.lc, s, rt, TODAY).orgs[0];
  const f = scopeFacts(facts(w.lc, [s], TODAY), user('u-hb-1')).filter(f => f.org === detail.key);
  const selected = executionBoard(w.lc, s, rt, TODAY, user('u-hb-1'), detail.key);
  assert.equal(money(selected.board.e.cost), money(f.reduce((a, f) => a + f.due, 0)));
  assert.equal(money(selected.runtime.occupied), money(f.reduce((a, f) => a + f.occupied, 0)));
  assert.equal(selected.board.e.target, detail.target);
  assert.equal(selected.board.e.actual, detail.actual);
  assert.ok(selected.scoped);
  assert.ok(executionBoard(w.lc, s, rt, TODAY, user('u-hb-1'), 'ZJ').empty);
  assert.ok(!executionAt(w.lc, '2026-10-31', TODAY).runtimes.some(r => r.schemeId === s.id));
  const past = executionAt(w.lc, '2026-11-25', TODAY);
  assert.ok(past.entries.every(e => e.time.slice(0, 10) <= '2026-11-25'));
  assert.equal(money(past.runtimes.find(r => r.schemeId === s.id)!.accrued), money(past.entries.filter(e => e.schemeId === s.id).reduce((a, e) => a + (e.d.accrued ?? 0), 0)));
});

test('投产比有基准才预警；通知负责人和财务，双入口共享事件及处置状态', () => {
  const w = buildSeed(), s = w.schemes.find(s => s.id === 'S-HB-31')!, rt = w.lc.runtimes.find(r => r.schemeId === s.id)!;
  assert.match(executionRoi(w.lc, s, rt, TODAY).reason, /基准/);
  const e = execOf(s, rt, TODAY);
  assert.ok(e.cost > 0 && e.output > 0 && e.outputUnit === '元');
  saveExecutionRule(ctx(w), s.id, { costAhead: .1, targetLag: .1, roiThreshold: .2, roiBaseline: e.output / e.cost * 2 });
  assert.ok(monitorAlerts(w.lc, w.schemes, user('u-hb-1'), TODAY).some(a => a.schemeId === s.id && a.rule === 'roiDeviate'));
  scanAlerts(ctx(w));
  const event = w.lc.alertRecords!.find(a => a.schemeId === s.id && a.rule === 'roiDeviate')!;
  assert.ok(event);
  const notices = w.lc.notices.filter(n => n.link.includes(`rec=${event.id}`));
  assert.ok(notices.some(n => n.to === 'u-hb-1'));
  assert.ok(notices.some(n => n.to === 'u-hb-3'));
  const count = w.lc.alertRecords!.length; scanAlerts(ctx(w)); assert.equal(w.lc.alertRecords!.length, count);
  assert.equal(needScan(w.lc, w.schemes, TODAY), false);
  ackAlert(ctx(w, 'u-hb-1'), event.id, '核对已发生投入');
  assert.equal(alertViews(w.lc, w.schemes, user('u-hb-3'), TODAY).find(v => v.rec.id === event.id)?.state, '处置中');
  saveExecutionRule(ctx(w), s.id, { costAhead: .1, targetLag: .1, roiThreshold: .2, roiBaseline: e.output / e.cost / 2 });
  scanAlerts(ctx(w));
  assert.equal(alertViews(w.lc, w.schemes, user('u-hb-1'), TODAY).find(v => v.rec.id === event.id)?.state, '已解除');
  assert.equal(rt.ruleHistory?.length, 1);
  assert.throws(() => saveExecutionRule(ctx(w, 'u-zj-3'), s.id, { costAhead: .1, targetLag: .1, roiThreshold: .2 }), /无权/);
});

test('发布审批版本只向对应机构渠道送达；重复发布不重复通知且拒绝越权', () => {
  const w = buildSeed(), c = ctx(w, 'u-hb-1');
  const rows = publishExecution(c, 'S-HB-31');
  assert.ok(rows.length);
  for (const row of rows) for (const id of row.recipients) { assert.equal(user(id).orgId, row.orgId); assert.ok(!user(id).channel || user(id).channel === row.channel); }
  const count = w.lc.notices.length; publishExecution(c, 'S-HB-31'); assert.equal(w.lc.notices.length, count);
  assert.throws(() => publishExecution(ctx(w, 'u-zj-1'), 'S-HB-31'), /本机构/);
  w.schemes.find(s => s.id === 'S-HB-31')!.status = 'draft';
  assert.throws(() => publishExecution(c, 'S-HB-31'), /已审批/);
});

test('临时预提幂等、月度共用在办锁，明细调整对账且纳入已结束未结清方案', () => {
  const w = freshAccrual(), c = ctx(w);
  const s = w.schemes.find(s => s.id === 'S-HB-31')!;
  s.basic.periodEnd = '2026-11-20';
  const opt = { kind: 'temporary' as const, cutoff: '2026-11-25', trigger: '阶段结束：节点01' };
  const id = genAccrual(c, '2026-11', '个险', opt), doc = w.lc.docs.find(d => d.id === id)!;
  assert.equal(genAccrual(c, '2026-11', '个险', opt), id);
  assert.ok(doc.schemeIds.includes(s.id));
  assert.ok(doc.payload.accrualDetails?.some(r => r.schemeId === s.id && r.agentCode && r.businessNo && r.item));
  assert.throws(() => genAccrual(c, '2026-11', '个险'), /尚未办结/);
  const row = doc.payload.accrual!.find(l => l.schemeId === s.id)!;
  setAccrualLine(c, id, s.id, Math.floor(row.final / 2), '专项重估核减');
  assert.equal(money(doc.payload.accrualDetails!.reduce((n, r) => n + r.amount, 0)), money(doc.amount));
  assert.throws(() => setAccrualLine(ctx(w, 'u-hb-1'), id, s.id, 1, '越权'), /发起人/);
  const approved = approve(w, id);
  const monthlyId = genAccrual(c, '2026-11', '个险');
  const monthly = w.lc.docs.find(d => d.id === monthlyId)!;
  for (const line of monthly.payload.accrual!) assert.equal(line.prev, w.lc.runtimes.find(r => r.schemeId === line.schemeId)!.accrued);
  approve(w, monthlyId);
  for (const line of monthly.payload.accrual!) assert.equal(w.lc.runtimes.find(r => r.schemeId === line.schemeId)!.accrued, line.final);
  assert.ok(approved.payload.voucher);
  const sap = structuredClone(w.lc.ifaces.find(i => i.docId === id && i.system === 'SAP'));
  const mart = w.lc.ifaces.find(i => i.docId === id && i.system === '财务数据集市')!;
  mart.status = '失败';
  retryAccrualTarget(c, id, '财务数据集市');
  assert.equal(mart.status, '成功');
  assert.deepEqual(w.lc.ifaces.find(i => i.docId === id && i.system === 'SAP'), sap);
  const n = w.lc.ifaces.length; retryAccrualTarget(c, id, '财务数据集市'); assert.equal(w.lc.ifaces.length, n);
});

test('审批期间发生兑现时复核预提余额、冲回基数和人事单明细', () => {
  const w = freshAccrual(), c = ctx(w), id = genAccrual(c, '2026-11', '个险', { kind: 'temporary', cutoff: TODAY, trigger: '专项重估：审批核对' });
  const doc = w.lc.docs.find(d => d.id === id)!, l = doc.payload.accrual!.find(l => l.final > 100)!;
  const rt = w.lc.runtimes.find(r => r.schemeId === l.schemeId)!;
  const original = l.final;
  rt.settled += 100; rt.accrued = Math.max(0, rt.accrued - 100);
  const previous = rt.accrued;
  approve(w, id);
  assert.equal(l.prev, previous);
  assert.equal(l.final, original - 100);
  assert.equal(money(doc.payload.accrualDetails!.filter(r => r.schemeId === l.schemeId).reduce((n, r) => n + r.settled, 0)), money(rt.settled));
  assert.equal(money(doc.payload.accrualDetails!.reduce((n, r) => n + r.amount, 0)), money(doc.amount));
});

test('非法日期和历史明细缺失不生成虚假预提数据，双目标推送先校验对账', () => {
  const w = freshAccrual(), c = ctx(w);
  assert.throws(() => genAccrual(c, '2026-02', '个险', { kind: 'temporary', cutoff: '2026-02-31', trigger: '异常日期' }), /有效/);
  assert.throws(() => genAccrual(c, '2026-12', '个险', { kind: 'temporary', cutoff: '2026-12-01', trigger: '未来' }), /未来/);
  const id = genAccrual(c, '2026-11', '个险', { kind: 'temporary', cutoff: TODAY, trigger: '专项核验' });
  const doc = approve(w, id);
  w.lc.ifaces = w.lc.ifaces.filter(i => i.docId !== id);
  doc.payload.accrualDetails![0].amount += 1;
  assert.throws(() => retryAccrualTarget(c, id, '财务数据集市'), /金额不一致/);
  delete doc.payload.accrualDetails;
  assert.throws(() => retryAccrualTarget(c, id, '财务数据集市'), /历史批次/);
  assert.throws(() => retryAccrualTarget(ctx(w, 'u-zj-3'), id, 'SAP'), /本机构/);
});
