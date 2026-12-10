import { buildSeed, TODAY } from '@/mock/lifecycle';
import * as E from '@/utils/engine';
import { USERS } from '@/mock/users';
import { balanceOf, costAt, evalMetrics, roiText, settleNet, settlePay } from '@/utils/lc';
import { todosOf, alertsOf } from '@/utils/insight';
import { checkScheme } from '@/utils/checks';
let w = buildSeed();
let lc = w.lc;
let hh = 8;
const at = (uid: string): E.Ctx => ({ w, user: USERS.find((u) => u.id === uid)!, now: `${TODAY} ${String(hh).padStart(2, '0')}:${String((hh++ * 7) % 60).padStart(2, '0')}` });
let fails = 0;
const ok = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(cond ? 'PASS' : 'FAIL', name, extra); };
const S = (id: string) => w.schemes.find((s) => s.id === id)!;
const R = (id: string) => lc.runtimes.find((r) => r.schemeId === id)!;
const D = (id: string) => lc.docs.find((d) => d.id === id)!;
const passAll = (docId: string) => { const d = D(docId); let i = 0; while (d.status === 'approving' && i++ < 10) E.act(at(d.steps.find((s) => s.status === 'current')!.userId!), docId, 'approve', '同意'); };
const expectFail = (name: string, fn: () => unknown, re?: RegExp) => { try { fn(); ok(name, false, '未拦截'); } catch (e: any) { ok(name, e instanceof E.BizError && (!re || re.test(e.message)), e.message.slice(0, 70)); } };
function inv(tag: string) {
  const bad: string[] = [];
  lc.pools.forEach((p) => {
    const b = balanceOf(lc, p.id);
    const rts = lc.runtimes.filter((r) => r.poolId === p.id);
    const sum = (k: 'occupied' | 'settled' | 'accrued' | 'reserved') => rts.reduce((a, r) => a + r[k], 0);
    const pend = lc.docs.filter((d) => d.status === 'approving' && ((d.type === 'adjust' && d.payload.adjustKind === '调剂') || d.type === 'allocate') && d.payload.poolId === p.id).reduce((a, d) => a + d.amount, 0);
    if (Math.abs(b.occupied - sum('occupied')) > 0.01) bad.push(`${p.id} occupied ${b.occupied} vs ${sum('occupied')}`);
    if (Math.abs(b.settled - sum('settled')) > 0.01) bad.push(`${p.id} settled ${b.settled} vs ${sum('settled')}`);
    if (Math.abs(b.accrued - sum('accrued')) > 0.01) bad.push(`${p.id} accrued ${b.accrued} vs ${sum('accrued')}`);
    if (Math.abs(b.reserved - sum('reserved') - pend) > 0.01) bad.push(`${p.id} reserved ${b.reserved} vs ${sum('reserved')}+${pend}`);
    if (b.available < -0.01) bad.push(`${p.id} available ${b.available}`);
  });
  lc.runtimes.forEach((r) => { if (r.settled > r.occupied + 0.01) bad.push(`${r.schemeId} settled>occupied`); if (r.accrued < 0) bad.push(`${r.schemeId} accrued<0`); });
  ok(`不变量：预算池流水与方案占用一致（${tag}）`, bad.length === 0, bad.slice(0, 4).join(' | '));
}
inv('演示数据');
console.log('状态', ['S-HB-31','S-HB-32','S-HB-33','S-HB-21','S-HB-22','S-HB-23','S-HB-24','S-HB-01','S-HB-13'].map((i) => `${i}:${S(i).status}`).join(' '), 'docs', lc.docs.length);
console.log('各角色待办', USERS.map((u) => `${u.name}${todosOf(lc, w.schemes, u, TODAY).length}`).join(' '));
console.log('张晓待办', todosOf(lc, w.schemes, USERS[0], TODAY).map((t) => `${t.kind}:${t.title}`).join(' | '));
console.log('张晓预警', alertsOf(lc, w.schemes, USERS[0], TODAY).map((t) => t.title + '/' + t.desc.slice(0, 26)).join(' | '));
ok('S-HB-32 变更已生效为 v2：现行预算仍为 190 万（=占用），变更后预算 220 万待办理追加', S('S-HB-32').version === 2 && R('S-HB-32').estimate === 1900000 && R('S-HB-32').origEstimate === 1900000 && R('S-HB-32').targetBudget === 2200000 && R('S-HB-32').occupied === 1900000);
ok('S-HB-24 已终止并释放', S('S-HB-24').status === 'terminated' && R('S-HB-24').occupied === 0);
ok('S-HB-23 草稿无必须处理项', checkScheme(S('S-HB-23')).filter((i) => i.level === 'error').length === 0);

// 1 立项：余额不足拦截 → 正常提交 → 退回释放 → 重新提交 → 逐级通过
const pXZ = lc.pools.find((p) => p.id === 'P-HB-XZ-26')!; const a0 = balanceOf(lc, pXZ.id).available;
console.log('P-HB-XZ-26 可用', a0);
expectFail('立项：预算池余额不足不得提交', () => E.submitInitiation(at('u-hb-1'), 'M-HB-2612', [{ schemeId: 'S-HB-23', amount: a0 + 1 }], ''), /余额/);
let d = E.submitInitiation(at('u-hb-1'), 'M-HB-2612', [{ schemeId: 'S-HB-23', amount: 900000 }], '12月三鑫津贴');
ok('立项提交：预占、状态审批中、生成编码', R('S-HB-23').reserved === 900000 && S('S-HB-23').status === 'reviewing' && /^\d\d-/.test(S('S-HB-23').code) && balanceOf(lc, pXZ.id).available === a0 - 900000);
expectFail('审批：非当前环节人员不能办理', () => E.act(at('u-hb-5'), d, 'approve', ''), /不由您/);
expectFail('审批：退回须填意见', () => E.act(at('u-hb-2'), d, 'reject', ''), /意见/);
E.act(at('u-hb-2'), d, 'reject', '请补充测算底稿');
ok('退回：预占释放、回到草稿', R('S-HB-23').reserved === 0 && S('S-HB-23').status === 'draft' && balanceOf(lc, pXZ.id).available === a0);
inv('立项退回后');
d = E.submitInitiation(at('u-hb-1'), 'M-HB-2612', [{ schemeId: 'S-HB-23', amount: 900000 }], '已补充');
passAll(d);
ok('立项通过：转正式占用、已立项待执行、接口回写', R('S-HB-23').occupied === 900000 && S('S-HB-23').status === 'approved' && lc.ifaces.some((f) => f.docId === d && f.biz === '预算占用回写'));
// 另一张在审立项单（S-HB-22）继续审批
const d22 = lc.docs.find((x) => x.type === 'initiation' && x.schemeIds.includes('S-HB-22') && x.status === 'approving')!; passAll(d22.id);
ok('在审立项单 S-HB-22 逐级通过', S('S-HB-22').status === 'approved');
inv('立项通过后');

// 2 兑现：超预算拦截 → 预算追加通过 → 兑现 → 推送 → 回执
const due = E.duePeriods(lc, S('S-HB-21'), TODAY); console.log('S-HB-21 待兑现期次', due.map((p) => p.label).join(','), '占用', R('S-HB-21').occupied, '已兑', R('S-HB-21').settled);
const sd = E.genSettle(at('u-hb-1'), 'S-HB-21', due[0].label);
console.log('兑现单应兑', D(sd).amount, '人数', D(sd).payload.people);
E.adjustSettleRow(at('u-hb-1'), sd, D(sd).payload.rows![0].id, -500, '重复计入，核减');
ok('特殊调整后金额联动', D(sd).amount === settleNet(D(sd)));
// 人为把应兑抬高以验证管控
const big = R('S-HB-21').occupied - R('S-HB-21').settled - D(sd).amount + 1000;
E.adjustSettleRow(at('u-hb-1'), sd, D(sd).payload.rows![1].id, big, '测试超预算');
expectFail('兑现：超出预算占用不得提交', () => E.submitDraft(at('u-hb-1'), sd), /超出预算占用/);
const adj = lc.docs.find((x) => x.type === 'adjust' && x.status === 'approving')!; passAll(adj.id);
ok('预算追加通过：占用增加', R('S-HB-21').occupied === 1750000, String(R('S-HB-21').occupied));
E.adjustSettleRow(at('u-hb-1'), sd, D(sd).payload.rows![1].id, 0, '恢复');
E.submitDraft(at('u-hb-1'), sd, '已核对'); passAll(sd);
ok('兑现审批通过：待推送', D(sd).payload.pay === 'pending' && !R('S-HB-21').settledPeriods.includes(due[0].label));
expectFail('推送：非财务机构范围外无单据', () => E.pushCommission(at('u-zj-3'), '2026-12'), /没有待推送/);
const set0 = R('S-HB-21').settled; const acc0 = R('S-HB-21').accrued;
const bid = E.pushCommission(at('u-hb-3'), '2026-12');
ok('推送佣金系统：兑现核销、预提冲销、接口待回执', R('S-HB-21').settled === set0 + D(sd).amount && R('S-HB-21').accrued === Math.max(0, acc0 - D(sd).amount) && lc.ifaces.some((f) => f.system === '佣金系统' && f.status === '待回执'), `accr ${acc0}→${R('S-HB-21').accrued}`);
E.confirmReceipt(at('u-hb-3'), bid);
ok('回执同步', lc.batches[0].status === '已回执');
inv('兑现推送后');

// 3 变更后预算追加（S-HB-32）
ok('待办：S-HB-32 需办理预算调整', todosOf(lc, w.schemes, USERS[0], TODAY).some((t) => t.kind === '待办理' && t.title.includes('单件奖')));
d = E.createAdjust(at('u-hb-1'), { adjustKind: '追加', schemeId: 'S-HB-32', poolId: R('S-HB-32').poolId!, amount: 300000, reason: '按变更后预算追加' }); passAll(d);
ok('追加后：现行预算 = 占用 = 变更后预算，待办消失', R('S-HB-32').occupied === 2200000 && R('S-HB-32').estimate === 2200000 && !todosOf(lc, w.schemes, USERS[0], TODAY).some((t) => t.key === 'adj-S-HB-32'));
expectFail('调减：不得超过未兑现占用', () => E.createAdjust(at('u-hb-1'), { adjustKind: '调减', schemeId: 'S-HB-32', poolId: R('S-HB-32').poolId!, amount: 99999999, reason: 'x' }), /上限/);

// 4 方案变更（S-HB-31）：生效日期管控、通过后版本切换
const cid = E.createChangeDraft(at('u-hb-1'), 'S-HB-31', '调整档位');
expectFail('变更：生效日期不得早于提交日', () => E.submitChange(at('u-hb-1'), cid, '2026-11-01', ''), /向后生效/);
S(cid).basic.name = S(cid).basic.name + '（调整）';
d = E.submitChange(at('u-hb-1'), cid, '2026-12-01', '名称调整'); passAll(d);
ok('变更通过：原 id 升为 v2，旧版存为历史版本', S('S-HB-31').version === 2 && S('S-HB-31').basic.name.endsWith('（调整）') && S(cid).status === 'archived' && S(cid).version === 1 && S('S-HB-31').status === 'running');

// 5 预提
expectFail('预提：非财务审核岗不得生成', () => E.genAccrual(at('u-hb-1'), '2026-11'), /财务审核岗/);
const acc = E.genAccrual(at('u-hb-3'), '2026-11', '个险');
console.log('11月预提', D(acc).payload.accrual!.map((l) => `${S(l.schemeId).basic.name.slice(-6)}:${l.basis}:${l.calc}(上期${l.prev})`).join(' | '));
E.setAccrualLine(at('u-hb-3'), acc, D(acc).payload.accrual![0].schemeId, D(acc).payload.accrual![0].calc + 100, '');
expectFail('预提：调整须填原因', () => E.submitDraft(at('u-hb-3'), acc), /原因/);
E.setAccrualLine(at('u-hb-3'), acc, D(acc).payload.accrual![0].schemeId, D(acc).payload.accrual![0].calc + 100, '月末大单未入账');
E.submitDraft(at('u-hb-3'), acc); passAll(acc);
ok('预提通过：SAP 凭证、预提余额更新', !!D(acc).payload.voucher && D(acc).payload.accrual!.every((l) => R(l.schemeId).accrued === l.final));
ok('已终止方案预提冲回为 0', R('S-HB-24').accrued === 0);
inv('预提后');

// 6 追回、终止、评价、模板
expectFail('追回：不得超过已兑现', () => E.createClawback(at('u-hb-1'), { schemeId: 'S-HB-21', method: '扣佣', reason: 'x', rows: [{ agentCode: 'a', name: 'b', policyNo: '', amount: 9e9, reason: '退保' }] }), /超过/);
d = E.createClawback(at('u-hb-1'), { schemeId: 'S-HB-21', method: '扣佣', reason: '退保', rows: [{ agentCode: 'HB1', name: '测试', policyNo: '1', amount: 3000, reason: '退保' }] }); passAll(d);
ok('追回通过：冲减已兑现并释放、待随批次扣减', D(d).payload.pay === 'pending' && R('S-HB-21').clawed === 3000);
const floor31 = E.terminateFloor(lc, S('S-HB-31'), R('S-HB-31'), TODAY);
expectFail('部分终止：保留金额低于截至终止日应兑未兑不得提交', () => E.createTerminate(at('u-hb-1'), { schemeId: 'S-HB-31', kind: '部分终止', date: TODAY, keep: floor31 - 1, reason: '政策调整' }), /不得低于/);
d = E.createTerminate(at('u-hb-1'), { schemeId: 'S-HB-31', kind: '部分终止', date: TODAY, keep: floor31 + 100000, reason: '政策调整' }); passAll(d);
ok('部分终止：按保留金额保留、其余释放、状态不变、预提余额不超过保留金额', R('S-HB-31').occupied === floor31 + 100000 + R('S-HB-31').settled && S('S-HB-31').status === 'running' && R('S-HB-31').accrued <= floor31 + 100000 && E.duePeriods(lc, S('S-HB-31'), TODAY)[0]?.label === '终止结算');
const ts = E.genSettle(at('u-hb-1'), 'S-HB-31', '终止结算'); console.log('终止结算应兑', D(ts).amount);
ok('终止结算应兑不超过保留金额', D(ts).amount <= floor31 + 100000 && D(ts).amount === floor31);
expectFail('评价：未结清不得评价', () => E.genEvaluate(at('u-hb-1'), 'S-HB-32'), /结清或终止/);
d = E.genEvaluate(at('u-hb-1'), 'S-HB-01');
expectFail('评价：须填结论', () => E.submitDraft(at('u-hb-1'), d), /结论/);
E.setEvaluate(at('u-hb-1'), d, { conclusion: '达成预期' }); E.submitDraft(at('u-hb-1'), d); passAll(d);
ok('评价通过：已评价、推送投产平台', S('S-HB-01').status === 'evaluated' && lc.ifaces.some((f) => f.docId === d && f.system === '智慧投产分析平台'));
{ const n0 = lc.templates.length; E.extractTemplate(at('u-hb-1'), 'S-HB-01', '首爆累计奖模板', '', ''); ok('模板萃取', lc.templates.length === n0 + 1 && lc.templates[0].status === '待审核'); }

// 7 额度下拨与调剂
const hq = lc.pools.find((p) => p.id === 'P-HQ-JL-27')!; const hb27 = lc.pools.find((p) => p.orgId === 'HB' && p.year === 2027)!; const t0 = balanceOf(lc, hb27.id).total;
expectFail('下拨：超过可用余额', () => E.createAllocate(at('u-hq-4'), hq.id, [{ orgId: 'HB', amount: 9e12 }], 'x'), /不足/);
d = E.createAllocate(at('u-hq-4'), hq.id, [{ orgId: 'HB', amount: 5000000 }, { orgId: 'ZJ', amount: 8000000 }], '追加下拨'); passAll(d);
ok('下拨通过：下级额度增加、新建浙江预算池', balanceOf(lc, hb27.id).total === t0 + 5000000 && lc.pools.some((p) => p.orgId === 'ZJ' && p.year === 2027 && p.subject === hq.subject));
expectFail('调剂：不得跨年度', () => E.createAdjust(at('u-hb-4'), { adjustKind: '调剂', poolId: 'P-HB-XZ-26', toPoolId: hb27.id, amount: 1, reason: 'x' }), /跨年度/);
d = E.createAdjust(at('u-hb-4'), { adjustKind: '调剂', poolId: 'P-HB-KH-26', toPoolId: 'P-HB-XZ-26', amount: 100000, reason: '结余调剂' });
ok('跨科目调剂增加上级复核环节', D(d).steps.some((s) => s.orgId === 'HQ' && s.role === 'budget'), D(d).steps.map((s) => s.name).join('>'));
E.withdraw(at('u-hb-4'), d); ok('撤回：预占释放', D(d).status === 'withdrawn');
inv('全部流程后');

// 8 台账型：立项后到期按清单结算
ok('台账型 S-HB-33 已立项', S('S-HB-33').status === 'approved' && R('S-HB-33').kind === 'ledger');

/* ================= 9 记账与互斥专项（每个场景使用独立的初始数据） ================= */
type X = ReturnType<typeof mk>;
function mk(date = TODAY) {
  w = buildSeed(); lc = w.lc; let n = 0;
  const at = (uid: string, d0 = date): E.Ctx => ({ w, user: USERS.find((u) => u.id === uid)!, now: `${d0} ${String(9 + Math.floor(n / 60)).padStart(2, '0')}:${String(n++ % 60).padStart(2, '0')}` });
  const pass = (id: string, d0 = date) => { const doc = D(id); let i = 0; while (doc.status === 'approving' && i++ < 10) E.act(at(doc.steps.find((s) => s.status === 'current')!.userId!, d0), id, 'approve', '同意'); };
  const rejectBy = (id: string, why = '请核对') => E.act(at(D(id).steps.find((s) => s.status === 'current')!.userId!), id, 'reject', why);
  if (date !== TODAY) E.tick(at('u-admin'));
  return { at, pass, rejectBy, date };
}
/** 恒等式：池流水合计=方案合计；现行预算=占用+已释放；已兑现≤占用；无负数；结清、终止后预提余额为 0 且占用=已兑现 */
function identities(tag: string) {
  const bad: string[] = [];
  lc.pools.forEach((p) => {
    const b = balanceOf(lc, p.id); const rts = lc.runtimes.filter((r) => r.poolId === p.id);
    const pend = lc.docs.filter((x) => x.status === 'approving' && ((x.type === 'adjust' && x.payload.adjustKind === '调剂') || x.type === 'allocate') && x.payload.poolId === p.id).reduce((a, x) => a + x.amount, 0);
    (['occupied', 'settled', 'accrued', 'reserved'] as const).forEach((k) => { const sum = rts.reduce((a, r) => a + r[k], 0) + (k === 'reserved' ? pend : 0); if (Math.abs(b[k] - sum) > 0.01) bad.push(`${p.id}.${k} 池${b[k]}≠方案${sum}`); });
    (['total', 'reserved', 'occupied', 'accrued', 'settled', 'released', 'available'] as const).forEach((k) => { if (b[k] < -0.01) bad.push(`${p.id}.${k}<0`); });
  });
  lc.runtimes.forEach((r) => {
    const s = S(r.schemeId); if (!s) return;
    (['reserved', 'occupied', 'accrued', 'settled', 'released', 'clawed'] as const).forEach((k) => { if (r[k] < -0.01) bad.push(`${r.schemeId}.${k}<0`); });
    if (r.settled > r.occupied + 0.01) bad.push(`${r.schemeId} 已兑现${r.settled}>占用${r.occupied}`);
    if (r.accrued > r.occupied - r.settled + 0.01) bad.push(`${r.schemeId} 预提${r.accrued}>未兑现占用`);
    if (!['draft', 'reviewing'].includes(s.status) && r.estimate != null && Math.abs(r.estimate - r.occupied - r.released) > 0.01) bad.push(`${r.schemeId} 现行预算${r.estimate}≠占用${r.occupied}+已释放${r.released}`);
    const closed = ['settled', 'evaluated', 'terminated'].includes(s.status);
    if (closed && r.accrued) bad.push(`${r.schemeId}(${s.status}) 仍有预提余额${r.accrued}`);
    if (closed && Math.abs(r.occupied - r.settled) > 0.01) bad.push(`${r.schemeId}(${s.status}) 占用${r.occupied}≠已兑现${r.settled}`);
    if (r.terminate?.kind === '部分终止' && r.accrued > r.occupied - r.settled + 0.01) bad.push(`${r.schemeId} 部分终止后预提余额超限`);
  });
  ok(`恒等式（${tag}）`, bad.length === 0, bad.slice(0, 4).join(' | '));
}
const todo1 = () => todosOf(lc, w.schemes, USERS[0], TODAY);
const P11 = '2026年11月'; const P12 = '2026年12月';
const row = (amt: number, code = 'HB1', name = '甲') => [{ agentCode: code, name, policyNo: '1', amount: amt, reason: '退保' }];
const passSeedAdj = (x: X) => x.pass(lc.docs.find((q) => q.type === 'adjust' && q.status === 'approving')!.id);

{ mk(); identities('初始数据'); }

// A1 同一期次只允许一张在办兑现单；退回后原单修改重提、沿用单号；作废后方可重新生成
{ const x = mk(); passSeedAdj(x);
  const a = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11); E.submitDraft(x.at('u-hb-1'), a); x.rejectBy(a);
  expectFail('A1 兑现单退回后不得另行生成同期次兑现单', () => E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11), /在办兑现单/);
  ok('A1 退回的兑现单出现在发起人待办', todo1().some((t) => t.kind === '已退回' && t.link === `/docs/${a}`));
  const no = D(a).no; E.resubmit(x.at('u-hb-1'), a); ok('A1 修改后重新提交：原单转回待提交、单号不变、保留历次轨迹', D(a).status === 'draft' && D(a).no === no && D(a).history?.length === 1);
  E.submitDraft(x.at('u-hb-1'), a); ok('A1 重新提交为第 2 次报送', D(a).round === 2 && D(a).status === 'approving');
  expectFail('A1 审批中不得另行生成', () => E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11), /在办兑现单/);
  x.pass(a); expectFail('A1 已审定待推送不得另行生成', () => E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11), /在办兑现单|不在待兑现范围/);
  E.pushCommission(x.at('u-hb-3'), '2026-12', '个险');
  ok('A1 同期次仅一张有效兑现单、仅核销一次', lc.docs.filter((q) => q.type === 'settle' && q.schemeIds[0] === 'S-HB-21' && q.payload.period === P11 && q.status !== 'voided').length === 1 && R('S-HB-21').settledPeriods.filter((p) => p === P11).length === 1);
  identities('A1 同期次重复兑现'); }
{ const x = mk();
  const a = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11);
  ok('A1 删除从未提交的草稿：不留记录', E.discardDoc(x.at('u-hb-1'), a) === 'deleted' && !D(a));
  const b = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11); E.submitDraft(x.at('u-hb-1'), b); E.withdraw(x.at('u-hb-1'), b);
  ok('A1 撤回的兑现单出现在待办', todo1().some((t) => t.link === `/docs/${b}`));
  expectFail('A1 作废已报送过的单据须填原因', () => E.discardDoc(x.at('u-hb-1'), b, ''), /作废原因/);
  ok('A1 作废后状态为已作废', E.discardDoc(x.at('u-hb-1'), b, '期次选择有误') === 'voided' && D(b).status === 'voided');
  const c2 = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11); ok('A1 作废后可重新生成、单号不重复', !!c2 && D(c2).no !== D(b).no);
  identities('A1 删除与作废'); }
// 评价单、预提单同样只保留一张在办
{ const x = mk();
  const a = E.genEvaluate(x.at('u-hb-1'), 'S-HB-01'); E.setEvaluate(x.at('u-hb-1'), a, { conclusion: 'x' }); E.submitDraft(x.at('u-hb-1'), a); x.rejectBy(a);
  ok('A1 评价单退回后再次发起返回原单', E.genEvaluate(x.at('u-hb-1'), 'S-HB-01') === a && lc.docs.filter((q) => q.type === 'evaluate' && q.schemeIds[0] === 'S-HB-01').length === 1);
  const c2 = E.genAccrual(x.at('u-hb-3'), '2026-11', '个险'); E.submitDraft(x.at('u-hb-3'), c2); x.rejectBy(c2);
  ok('A1 预提单退回后再次生成返回原单', E.genAccrual(x.at('u-hb-3'), '2026-11', '个险') === c2 && lc.docs.filter((q) => q.type === 'accrual' && q.payload.month === '2026-11').length === 1);
  E.resubmit(x.at('u-hb-3'), c2); E.submitDraft(x.at('u-hb-3'), c2); x.pass(c2); ok('A1 预提单修改后重新提交并通过', D(c2).status === 'approved' && D(c2).round === 2);
  identities('A1 评价与预提'); }

// A2 兑现期次顺序、在办扣减、同批核销顺序
{ const x = mk('2027-01-05'); passSeedAdj(x);
  const due = E.duePeriods(lc, S('S-HB-21'), x.date);
  ok('A2 多期待兑：后一期标记须先办理前一期', due.length === 2 && !due[0].blocked && !!due[1].blocked, due.map((p) => `${p.label}:${p.blocked ?? '可办'}`).join(' '));
  expectFail('A2 不得先生成后一期（末期）兑现单', () => E.genSettle(x.at('u-hb-1'), 'S-HB-21', P12), /顺序/);
  const d1 = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11);
  expectFail('A2 前一期仅为草稿时不得生成后一期', () => E.genSettle(x.at('u-hb-1'), 'S-HB-21', P12), /顺序/);
  E.submitDraft(x.at('u-hb-1'), d1);
  expectFail('A2 前一期审批中不得生成后一期', () => E.genSettle(x.at('u-hb-1'), 'S-HB-21', P12), /顺序/);
  x.pass(d1);
  const d2 = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P12);
  const r = R('S-HB-21');
  ok('A2 后一期系统应兑已扣除前一期在办金额，累计不超过预算占用', D(d2).amount <= costAt(S('S-HB-21'), r, '2026-12-31') - r.settled - D(d1).amount + 0.01 && r.settled + D(d1).amount + D(d2).amount <= r.occupied + 0.01, `11月 ${D(d1).amount} 12月 ${D(d2).amount} 占用 ${r.occupied} 已兑 ${r.settled}`);
  let over = false; try { E.submitDraft(x.at('u-hb-1'), d2); } catch { over = true; }
  if (!over) { x.pass(d2); E.pushCommission(x.at('u-hb-3'), '2027-01', '个险');
    ok('A2 同批推送按期次先后核销，末期核销后结清并释放结余', S('S-HB-21').status === 'settled' && r.settledPeriods.join() === ['2026年10月', P11, P12].join() && r.occupied === r.settled && r.accrued === 0);
    const es = lc.entries.filter((e) => e.schemeId === 'S-HB-21' && e.kind === '兑现核销').slice(-2).map((e) => e.note); ok('A2 核销流水顺序：先 11 月后 12 月', es.join() === [P11, P12].join(), es.join()); }
  else ok('A2 末期超预算被拦截（需先追加）', true);
  identities('A2 期次顺序与同批核销'); }

// A3 终止互斥
{ const x = mk();
  const a = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11);
  const seed = lc.docs.find((q) => q.type === 'adjust' && q.status === 'approving')!;
  expectFail('A3 预算调整单审批中不得发起终止', () => E.createTerminate(x.at('u-hb-1'), { schemeId: 'S-HB-21', kind: '全部终止', date: TODAY, keep: 0, reason: 'x' }), /预算调整单/);
  x.rejectBy(seed.id);
  const t0 = E.createTerminate(x.at('u-hb-1'), { schemeId: 'S-HB-21', kind: '全部终止', date: TODAY, keep: 0, reason: 'x' });
  ok('A3 兑现单为草稿、预算调整单已退回时可以发起终止', D(t0).status === 'approving');
  expectFail('A3 终止单审批中不得提交兑现单', () => E.submitDraft(x.at('u-hb-1'), a), /终止单/);
  expectFail('A3 终止单审批中不得办理预算调整', () => E.createAdjust(x.at('u-hb-1'), { adjustKind: '调减', schemeId: 'S-HB-21', poolId: 'P-HB-JS-26', amount: 1000, reason: 't' }), /终止单|在办/);
  x.pass(t0);
  ok('A3 终止通过：草稿兑现单与已退回的预算调整单自动作废、占用=已兑现、预提余额为 0', !D(a) && seed.status === 'voided' && S('S-HB-21').status === 'terminated' && R('S-HB-21').occupied === R('S-HB-21').settled && R('S-HB-21').accrued === 0 && R('S-HB-21').reserved === 0, `预占 ${R('S-HB-21').reserved}`);
  identities('A3 草稿不阻塞终止'); }
{ const x = mk(); passSeedAdj(x);
  const a = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11); E.submitDraft(x.at('u-hb-1'), a);
  expectFail('A3 兑现单审批中不得发起终止', () => E.createTerminate(x.at('u-hb-1'), { schemeId: 'S-HB-21', kind: '全部终止', date: TODAY, keep: 0, reason: 'x' }), /兑现单/);
  x.pass(a);
  expectFail('A3 兑现单已审定待推送不得发起终止', () => E.createTerminate(x.at('u-hb-1'), { schemeId: 'S-HB-21', kind: '全部终止', date: TODAY, keep: 0, reason: 'x' }), /待推送|兑现单/);
  E.pushCommission(x.at('u-hb-3'), '2026-12', '个险');
  const t0 = E.createTerminate(x.at('u-hb-1'), { schemeId: 'S-HB-21', kind: '全部终止', date: TODAY, keep: 0, reason: 'x' }); x.pass(t0);
  ok('A3 推送核销后终止：已终止状态不被覆盖，占用=已兑现', S('S-HB-21').status === 'terminated' && R('S-HB-21').occupied === R('S-HB-21').settled);
  expectFail('A3 已终止方案不得再推送或生成兑现', () => E.genSettle(x.at('u-hb-1'), 'S-HB-21', P12), /./);
  identities('A3 兑现在途时终止'); }
{ const x = mk();
  const cid = E.createChangeDraft(x.at('u-hb-1'), 'S-HB-31', '调整'); S(cid).basic.name += '（调）';
  expectFail('A3 已有变更草稿时不得再次发起变更', () => E.createChangeDraft(x.at('u-hb-1'), 'S-HB-31', '调整2'), /./);
  const cd = E.submitChange(x.at('u-hb-1'), cid, '2026-12-05', '');
  expectFail('A3 变更单审批中不得发起终止', () => E.createTerminate(x.at('u-hb-1'), { schemeId: 'S-HB-31', kind: '全部终止', date: TODAY, keep: 0, reason: 'x' }), /变更单/);
  x.rejectBy(cd);
  const t0 = E.createTerminate(x.at('u-hb-1'), { schemeId: 'S-HB-31', kind: '全部终止', date: TODAY, keep: 0, reason: 'x' }); x.pass(t0);
  ok('A3 终止通过：已退回的变更单自动作废、变更草稿删除', D(cd).status === 'voided' && !S(cid) && S('S-HB-31').status === 'terminated');
  expectFail('A3 终止后不得再发起变更', () => E.createChangeDraft(x.at('u-hb-1'), 'S-HB-31', 'x'), /./);
  identities('A3 变更在办时终止'); }
{ const x = mk();
  expectFail('A3 终止日期不得晚于方案期间止日', () => E.createTerminate(x.at('u-hb-1'), { schemeId: 'S-HB-31', kind: '部分终止', date: '2027-06-01', keep: 26000000, reason: 'x' }), /方案期间/);
  expectFail('A3 终止日期不得早于发起日', () => E.createTerminate(x.at('u-hb-1'), { schemeId: 'S-HB-31', kind: '全部终止', date: '2020-01-01', keep: 0, reason: 'x' }), /不得早于/);
  const r = R('S-HB-31'); const floor = E.terminateFloor(lc, S('S-HB-31'), r, TODAY);
  expectFail('A3 部分终止保留金额低于截至终止日应兑未兑', () => E.createTerminate(x.at('u-hb-1'), { schemeId: 'S-HB-31', kind: '部分终止', date: TODAY, keep: 1000000, reason: 't' }), /不得低于/);
  expectFail('A3 部分终止保留金额超过未兑现占用', () => E.createTerminate(x.at('u-hb-1'), { schemeId: 'S-HB-31', kind: '部分终止', date: TODAY, keep: r.occupied - r.settled + 1, reason: 't' }), /不得超过/);
  const t0 = E.createTerminate(x.at('u-hb-1'), { schemeId: 'S-HB-31', kind: '部分终止', date: TODAY, keep: floor, reason: 't' });
  expectFail('A3 同一方案只允许一张在办终止单', () => E.createTerminate(x.at('u-hb-1'), { schemeId: 'S-HB-31', kind: '全部终止', date: TODAY, keep: 0, reason: 't' }), /在办/);
  x.rejectBy(t0); const no = D(t0).no;
  const t1 = E.resubmit(x.at('u-hb-1'), t0, { keep: floor + 50000 }); ok('A3 终止单退回后在原单修改重提，沿用单号', t1 === t0 && D(t0).no === no && D(t0).payload.keep === floor + 50000 && D(t0).round === 2);
  x.pass(t0);
  const sd = E.genSettle(x.at('u-hb-1'), 'S-HB-31', '终止结算'); ok('A3 终止结算应兑不超过保留金额，可正常提交', D(sd).amount <= floor + 50000); E.submitDraft(x.at('u-hb-1'), sd);
  const ad = E.createAdjust(x.at('u-hb-1'), { adjustKind: '追加', schemeId: 'S-HB-31', poolId: r.poolId!, amount: 100000, reason: 't' }); ok('A3 部分终止后仍可办理预算追加', D(ad).status === 'approving');
  x.pass(sd); E.pushCommission(x.at('u-hb-3'), '2026-12', '个险');
  ok('A3 终止结算核销后方案为已终止、结余释放，审批中的追加单由系统退回并作废、预占释放', S('S-HB-31').status === 'terminated' && r.occupied === r.settled && r.accrued === 0 && r.reserved === 0 && D(ad).status === 'voided', `${S('S-HB-31').status} occ ${r.occupied} set ${r.settled} res ${r.reserved}`);
  identities('A3 部分终止与终止结算'); }

// A4 调减扣减在办兑现；同类单据一张在办；通过时复核
{ const x = mk();
  const r = R('S-HB-21'); const d1 = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11); E.submitDraft(x.at('u-hb-1'), d1);
  const head = r.occupied - r.settled;
  expectFail('A4 已有在办预算调整单（种子追加单）时不得再发起调减', () => E.createAdjust(x.at('u-hb-1'), { adjustKind: '调减', schemeId: 'S-HB-21', poolId: 'P-HB-JS-26', amount: 1000, reason: 't' }), /在办/);
  passSeedAdj(x);
  expectFail('A4 调减上限须扣除审批中的兑现金额', () => E.createAdjust(x.at('u-hb-1'), { adjustKind: '调减', schemeId: 'S-HB-21', poolId: 'P-HB-JS-26', amount: head, reason: 't' }), /上限/);
  ok('A4 可调减上限 = 占用 − 已兑现 − 在办兑现', E.adjustDownRoom(lc, r) === r.occupied - r.settled - D(d1).amount);
  const a = E.createAdjust(x.at('u-hb-1'), { adjustKind: '调减', schemeId: 'S-HB-21', poolId: 'P-HB-JS-26', amount: E.adjustDownRoom(lc, r), reason: 't' });
  expectFail('A4 同一方案不得并行第二张调减', () => E.createAdjust(x.at('u-hb-1'), { adjustKind: '调减', schemeId: 'S-HB-21', poolId: 'P-HB-JS-26', amount: 1, reason: 't' }), /在办/);
  const est0 = r.estimate!; const amt = D(a).amount; x.pass(a);
  ok('A4 调减通过：现行预算与占用同步减少', r.estimate === est0 - amt && r.occupied === est0 - amt - r.released);
  x.pass(d1); E.pushCommission(x.at('u-hb-3'), '2026-12', '个险');
  ok('A4 调减后兑现仍可足额核销', r.settled <= r.occupied && r.settledPeriods.includes(P11));
  identities('A4 调减与兑现并行'); }
{ const x = mk(); passSeedAdj(x); const r = R('S-HB-21');
  const a = E.createAdjust(x.at('u-hb-1'), { adjustKind: '调减', schemeId: 'S-HB-21', poolId: 'P-HB-JS-26', amount: r.occupied - r.settled, reason: 't' });
  let blocked = false; let d1 = '';
  try { d1 = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11); E.submitDraft(x.at('u-hb-1'), d1); } catch (e) { blocked = e instanceof E.BizError; }
  if (!blocked) { let stopped = ''; try { x.pass(a); } catch (e: any) { stopped = e.message; }
    ok('A4 通过时复核：调减审批期间出现在办兑现，末环节不得通过', /复核未通过/.test(stopped) && D(a).status === 'approving', stopped.slice(0, 60)); }
  else ok('A4 调减在办时兑现提交被拦截', true);
  identities('A4 通过时复核'); }
{ const x = mk();
  const seed = lc.docs.find((q) => q.type === 'adjust' && q.status === 'approving')!; const r = R('S-HB-21');
  ok('A4 审批中的追加记入方案预占，池与方案一致', r.reserved === seed.amount);
  x.rejectBy(seed.id); ok('A4 追加退回：预占释放', r.reserved === 0 && balanceOf(lc, 'P-HB-JS-26').reserved === 0);
  ok('A4 退回的预算调整单出现在待办', todo1().some((t) => t.kind === '已退回' && t.link === `/docs/${seed.id}`));
  const no = seed.no; const id = E.resubmit(x.at('u-hb-1'), seed.id, { amount: 200000 });
  ok('A4 预算调整单修改后重新提交：沿用单号、金额更新、重新预占', id === seed.id && seed.no === no && seed.amount === 200000 && r.reserved === 200000 && seed.round === 2 && seed.history?.length === 1);
  x.pass(seed.id); ok('A4 追加通过：现行预算=占用，无预算调整待办', r.estimate === 1800000 && r.occupied === 1800000 && r.reserved === 0 && !todo1().some((t) => t.key === 'adj-S-HB-21'));
  identities('A4 追加退回与重提'); }

// A5 追回：在办扣减、原兑现单人员与金额上限、扣回接口
{ const x = mk(); const r = R('S-HB-01'); const set0 = r.settled;
  const a = E.createClawback(x.at('u-hb-1'), { schemeId: 'S-HB-01', method: '扣佣', reason: 'x', rows: row(set0) });
  expectFail('A5 并行追回合计不得超过已兑现净额', () => E.createClawback(x.at('u-hb-1'), { schemeId: 'S-HB-01', method: '追款', reason: 'x', rows: row(1) }), /可追回上限/);
  x.pass(a); ok('A5 追回通过：已兑现净额与占用同步冲减，不为负', r.settled === 0 && r.occupied === 0 && r.clawed >= set0);
  const bid = E.pushCommission(x.at('u-hb-3'), '2026-12', '个险'); const bt = lc.batches.find((q) => q.id === bid)!;
  ok('A5 仅含追回的批次：金额为负，接口业务为“奖励扣回”', bt.amount === -set0 && lc.ifaces.find((f) => f.id === bt.ifaceId)!.biz === '奖励扣回');
  identities('A5 并行追回'); }
{ const x = mk(); const r = R('S-HB-21');
  const src = lc.docs.find((q) => q.type === 'settle' && q.schemeIds[0] === 'S-HB-21' && q.status === 'approved' && q.payload.pay !== 'pending')!; const r0 = src.payload.rows![0];
  expectFail('A5 从原兑现单追回：人员须在原兑现明细内', () => E.createClawback(x.at('u-hb-1'), { schemeId: 'S-HB-21', settleDocId: src.id, method: '扣佣', reason: 'x', rows: row(10, 'NOPE', '无此人') }), /不在兑现单/);
  expectFail('A5 从原兑现单追回：不得超过个人应兑金额', () => E.createClawback(x.at('u-hb-1'), { schemeId: 'S-HB-21', settleDocId: src.id, method: '扣佣', reason: 'x', rows: row(r0.amount + r0.adjust + 1, r0.agentCode, r0.name) }), /可追回上限/);
  const a = E.createClawback(x.at('u-hb-1'), { schemeId: 'S-HB-21', settleDocId: src.id, method: '下期抵扣', reason: 'x', rows: row(r0.amount + r0.adjust, r0.agentCode, r0.name) });
  expectFail('A5 同一人员在办追回已占满时不得再追', () => E.createClawback(x.at('u-hb-1'), { schemeId: 'S-HB-21', settleDocId: src.id, method: '扣佣', reason: 'x', rows: row(1, r0.agentCode, r0.name) }), /可追回上限/);
  const set0 = r.settled; x.pass(a);
  ok('A5 下期抵扣追回通过：已兑现净额冲减，不进入发放批次', r.settled === set0 - D(a).amount && D(a).payload.pay !== 'pending');
  passSeedAdj(x);
  const sd = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11);
  ok('A5 下期抵扣：后续期次兑现单带出抵扣，实发 = 应兑 − 抵扣', (D(sd).payload.offsets ?? []).reduce((s, o) => s + o.amount, 0) === D(a).amount && settlePay(D(sd)) === settleNet(D(sd)) - D(a).amount);
  E.submitDraft(x.at('u-hb-1'), sd); x.pass(sd); const bid = E.pushCommission(x.at('u-hb-3'), '2026-12', '个险'); const bt = lc.batches.find((q) => q.id === bid)!;
  ok('A5 批次推送金额为实发净额，预算核销仍按应兑', bt.amount === settlePay(D(sd)) && E.offsetState(lc, D(a)).left === 0);
  identities('A5 原兑现单追回与下期抵扣'); }
{ const x = mk();
  expectFail('A5 已无后续期次的方案不得选择下期抵扣', () => E.createClawback(x.at('u-hb-1'), { schemeId: 'S-HB-01', method: '下期抵扣', reason: 'x', rows: row(100) }), /后续兑现期次/); }

// A6 预提：财务岗、月份顺序、一张在办、上限、通过时重核、结清冲回
{ const x = mk();
  expectFail('A6 经办人不得生成预提单', () => E.genAccrual(x.at('u-hb-1'), '2026-11'), /财务审核岗/);
  expectFail('A6 已完成预提的月份不得补做', () => E.genAccrual(x.at('u-hb-3'), '2026-06', '个险'), /已完成预提|关账/);
  expectFail('A6 不得生成未来月份预提', () => E.genAccrual(x.at('u-hb-3'), '2026-12', '个险'), /未来月份/);
  const b = E.genAccrual(x.at('u-hb-3'), '2026-11', '个险'); const l = D(b).payload.accrual!.find((q) => S(q.schemeId).status !== 'terminated')!;
  expectFail('A6 预提金额不得超过预提上限（占用 − 已兑现）', () => E.setAccrualLine(x.at('u-hb-3'), b, l.schemeId, 9e8, '测试'), /上限/);
  ok('A6 预提待办归财务审核岗，不再出现在经办人待办', !todo1().some((t) => t.title.startsWith('预提')) );
  E.submitDraft(x.at('u-hb-3'), b);
  ok('A6 预提审批不由发起人本人审批', D(b).steps.every((s) => s.userId !== 'u-hb-3'), D(b).steps.map((s) => s.name).join('>'));
  x.pass(b); ok('A6 预提通过：各方案预提余额 ≤ 占用 − 已兑现', D(b).payload.accrual!.every((q) => R(q.schemeId).accrued <= R(q.schemeId).occupied - R(q.schemeId).settled));
  expectFail('A6 已通过月份不得重做', () => E.genAccrual(x.at('u-hb-3'), '2026-11', '个险'), /已完成预提|关账/);
  identities('A6 预提月份与上限'); }
{ const x = mk('2027-01-05'); passSeedAdj(x);
  const acc = E.genAccrual(x.at('u-hb-3'), '2026-11', '个险'); E.submitDraft(x.at('u-hb-3'), acc); x.pass(acc);
  const acc2 = E.genAccrual(x.at('u-hb-3'), '2026-12', '个险');
  expectFail('A6 同一机构渠道只允许一张在办预提单', () => E.genAccrual(x.at('u-hb-3'), '2027-01', '个险'), /在办/);
  E.submitDraft(x.at('u-hb-3'), acc2);
  const line0 = D(acc2).payload.accrual!.find((q) => q.schemeId === 'S-HB-21')!.final;
  const d1 = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11); E.submitDraft(x.at('u-hb-1'), d1); x.pass(d1); E.pushCommission(x.at('u-hb-3'), '2027-01', '个险');
  const d2 = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P12);
  try { E.submitDraft(x.at('u-hb-1'), d2); } catch { E.importSettle(x.at('u-hb-1'), d2, 'x.xlsx', R('S-HB-21').occupied - R('S-HB-21').settled, 100); E.submitDraft(x.at('u-hb-1'), d2); }
  x.pass(d2); E.pushCommission(x.at('u-hb-3'), '2027-01', '个险');
  ok('A6 末期兑现后方案结清、预提余额冲回为 0', S('S-HB-21').status === 'settled' && R('S-HB-21').accrued === 0);
  x.pass(acc2); const line = D(acc2).payload.accrual!.find((q) => q.schemeId === 'S-HB-21')!;
  ok('A6 预提单审批期间方案已结清：通过时重核为 0，不再挂账', R('S-HB-21').accrued === 0 && line.final === 0 && (line0 === 0 || (line.submitted === line0 && !!line.recheck)), `提交 ${line0} → 通过 ${line.final}`);
  identities('A6 预提在审期间结清'); }
{ const x = mk('2026-12-25');
  const acc = E.genAccrual(x.at('u-hb-3'), '2026-11', '个险'); E.submitDraft(x.at('u-hb-3'), acc); x.pass(acc);
  const t0 = E.createTerminate(x.at('u-hb-1'), { schemeId: 'S-HB-32', kind: '全部终止', date: x.date, keep: 0, reason: 't' }); x.pass(t0);
  ok('A6 终止通过即时冲回预提余额并生成 SAP 冲回记录', R('S-HB-32').accrued === 0 && lc.ifaces.some((f) => f.system === 'SAP' && f.biz === '预提冲回'));
  const acc2 = E.genAccrual(x.at('u-hb-3'), '2026-12', '个险'); const led = D(acc2).payload.accrual!.find((q) => q.schemeId === 'S-HB-33');
  ok('A6 台账登记型方案到期未结算：按未兑现占用纳入预提', !!led && led.final === R('S-HB-33').occupied - R('S-HB-33').settled, JSON.stringify(led ?? {}));
  identities('A6 终止冲回与台账预提'); }

// A7 版本与现行预算
{ const x = mk();
  const sd = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11);
  const cid = E.createChangeDraft(x.at('u-hb-1'), 'S-HB-21', '调整'); S(cid).basic.name += '（调）'; S(cid).basic.budgetAmount = 1900000;
  const cd = E.submitChange(x.at('u-hb-1'), cid, '2026-12-05', ''); x.pass(cd);
  const r = R('S-HB-21');
  ok('A7 变更通过：现行预算不变、记录变更后预算、出现预算调整待办', r.estimate === 1600000 && r.targetBudget === 1900000 && r.occupied === 1600000);
  ok('A7 11 月统计期适用变更前版本，兑现草稿无须重新生成', D(sd).payload.version === 1 && S('S-HB-21').version === 2);
  D(sd).payload.version = 9;
  expectFail('A7 版本不符的兑现单不得提交，提示重新生成', () => E.submitDraft(x.at('u-hb-1'), sd), /重新生成/);
  E.regenSettle(x.at('u-hb-1'), sd); ok('A7 按当前版本重新生成后恢复为适用版本', D(sd).payload.version === 1);
  E.submitDraft(x.at('u-hb-1'), sd); ok('A7 重新生成后可提交', D(sd).status === 'approving');
  ok('A7 应兑测算基数不随预算追加变化', (() => { const c0 = costAt(S('S-HB-21'), r, '2026-11-30'); passSeedAdj(x); return costAt(S('S-HB-21'), r, '2026-11-30') === c0; })());
  ok('A7 种子追加通过后：变更后预算仍待办理（现行 175 万 ≠ 190 万），待办提示差额', r.estimate === 1750000 && todo1().some((t) => t.key === 'adj-S-HB-21' && /追加/.test(t.desc)));
  identities('A7 版本与现行预算'); }
{ const x = mk(); passSeedAdj(x); const r = R('S-HB-21');
  ok('A7 追加通过后无虚假预算调整待办：现行预算=占用', r.estimate === r.occupied && r.estimate === 1750000 && r.origEstimate === 1600000 && !todo1().some((t) => t.key === 'adj-S-HB-21')); }

// A8 特殊调整、零兑现、台账结算
{ const x = mk(); const a = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11); const r0 = D(a).payload.rows![0];
  expectFail('A8 特殊调整后个人应兑不得为负', () => E.adjustSettleRow(x.at('u-hb-1'), a, r0.id, -r0.amount * 10, 'x'), /不得为负|不得超过/);
  expectFail('A8 导入清单合计不得为负', () => E.importSettle(x.at('u-hb-1'), a, 'a.xlsx', -1, 0), /负数/); }
{ const x = mk('2026-12-25');
  const due = E.duePeriods(lc, S('S-HB-33'), x.date); ok('A8 台账型方案到期进入待兑现', S('S-HB-33').status === 'running' && due.length === 1, `${S('S-HB-33').status} ${due.map((p) => p.label).join()}`);
  const a = E.genSettle(x.at('u-hb-1'), 'S-HB-33', due[0].label);
  expectFail('A8 台账型方案未导入结算清单不得提交', () => E.submitDraft(x.at('u-hb-1'), a), /导入/);
  E.importSettle(x.at('u-hb-1'), a, '结算清单.xlsx', 0, 0);
  expectFail('A8 末期零兑现须确认后提交', () => E.submitDraft(x.at('u-hb-1'), a), /零兑现/);
  expectFail('A8 结算金额不得超过预算占用', () => { E.importSettle(x.at('u-hb-1'), a, '结算清单.xlsx', R('S-HB-33').occupied + 1, 1); E.submitDraft(x.at('u-hb-1'), a); }, /超出预算占用/);
  E.importSettle(x.at('u-hb-1'), a, '结算清单.xlsx', 300000, 30); E.submitDraft(x.at('u-hb-1'), a); x.pass(a);
  if (D(a).payload.pay === 'pending') E.pushCommission(x.at('u-hb-3'), '2026-12', '个险');
  const r = R('S-HB-33'); ok('A8 台账型结算：按实际金额核销、结余释放、结清', S('S-HB-33').status === 'settled' && r.settled === 300000 && r.occupied === 300000 && r.released === 60000, `${S('S-HB-33').status} set ${r.settled} occ ${r.occupied} rel ${r.released}`);
  identities('A8 台账结算'); }

// A9 立项单退回、撤回后的重提与删除
{ const x = mk();
  const d0 = E.submitInitiation(x.at('u-hb-1'), 'M-HB-2612', [{ schemeId: 'S-HB-23', amount: 900000 }], ''); E.withdraw(x.at('u-hb-1'), d0);
  ok('A9 立项撤回：事件记为“撤回”，出现在待办', /撤回/.test(R('S-HB-23').events.slice(-1)[0].text) && todo1().some((t) => t.link === `/docs/${d0}`), R('S-HB-23').events.slice(-1)[0].text);
  const d2 = E.submitInitiation(x.at('u-hb-1'), 'M-HB-2612', [{ schemeId: 'S-HB-23', amount: 800000 }], '调整预算');
  ok('A9 重新提交立项沿用原单号，不产生第二张单', d2 === d0 && D(d0).round === 2 && D(d0).amount === 800000 && R('S-HB-23').reserved === 800000);
  x.rejectBy(d0); ok('A9 立项退回：预占释放、退回待办', R('S-HB-23').reserved === 0 && todo1().some((t) => t.kind === '已退回' && t.link === `/docs/${d0}`));
  E.deleteScheme(x.at('u-hb-1'), 'S-HB-23');
  ok('A9 删除子方案草稿：退回的立项单随之作废', !S('S-HB-23') && !R('S-HB-23') && D(d0).status === 'voided');
  identities('A9 立项重提与删除'); }
{ const x = mk();
  const cid = E.createChangeDraft(x.at('u-hb-1'), 'S-HB-31', '调整'); E.discardChange(x.at('u-hb-1'), cid);
  ok('A9 放弃变更：变更草稿删除，可重新发起', !S(cid) && !!E.createChangeDraft(x.at('u-hb-1'), 'S-HB-31', '再调整')); }

// E3 兑现周期读子方案配置；E6 超预算折算
{ mk('2027-02-01');
  ok('E3 逐月奖励方案按月分期', E.duePeriods(lc, S('S-HB-21'), '2027-02-01').map((p) => p.label).join() === [P11, P12].join());
  const once = w.schemes.filter((s) => lc.runtimes.some((r) => r.schemeId === s.id) && !s.rewards.some((r) => r.periodic?.periods));
  ok('E3 未配置逐期的方案期满一次兑现（仅“全期”一期）', once.length > 0 && once.every((s) => { const r = lc.runtimes.find((q) => q.schemeId === s.id)!; return r.settledPeriods.every((p) => p === '全期' || p === '终止结算'); }), `${once.length} 个`); }
{ const x = mk(); const r = R('S-HB-21'); x.rejectBy(lc.docs.find((q) => q.type === 'adjust' && q.status === 'approving')!.id); E.discardDoc(x.at('u-hb-1'), lc.docs.find((q) => q.type === 'adjust' && q.status === 'rejected' && q.schemeIds[0] === 'S-HB-21')!.id, '改为调减');
  const dn = E.createAdjust(x.at('u-hb-1'), { adjustKind: '调减', schemeId: 'S-HB-21', poolId: 'P-HB-JS-26', amount: 600000, reason: 't' }); x.pass(dn);
  const room = r.occupied - r.settled;
  S('S-HB-21').settlement.schemeCap.overflow = 'warn';
  const w1 = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11);
  ok('E6 仅预警配置：生成时不折算', !D(w1).payload.scale && D(w1).amount > room);
  expectFail('E6 仅预警配置：超出预算占用硬拦截', () => E.submitDraft(x.at('u-hb-1'), w1), /超出预算占用/);
  S('S-HB-21').settlement.schemeCap.overflow = 'prorate'; E.regenSettle(x.at('u-hb-1'), w1);
  const sc = D(w1).payload.scale!;
  ok('E6 同比例折算：折后应兑 = 可兑预算，明细带原应兑与折算系数', !!sc && D(w1).amount === room && sc.raw > room && Math.abs(sc.factor - room / sc.raw) < 1e-9 && D(w1).payload.rows!.every((q) => q.raw != null && q.factor != null && q.amount <= q.raw!), `原应兑 ${sc?.raw} 折后 ${D(w1).amount} 系数 ${sc?.factor.toFixed(4)}`);
  E.submitDraft(x.at('u-hb-1'), w1); x.pass(w1); E.pushCommission(x.at('u-hb-3'), '2026-12', '个险');
  ok('E6 折算后核销不超预算占用，压降部分不在后续期次补发', r.settled <= r.occupied && E.dueAmount(lc, S('S-HB-21'), r, '2026-11-30') === 0);
  identities('E6 超预算折算'); }

// 第14条 发放批次按渠道分批、人数按工号去重；净额口径；评价口径
{ const x = mk(); passSeedAdj(x);
  const d1 = E.genSettle(x.at('u-hb-1'), 'S-HB-21', P11); E.submitDraft(x.at('u-hb-1'), d1); x.pass(d1);
  expectFail('14 推送指定渠道：银代渠道无待推送单据', () => E.pushCommission(x.at('u-hb-3'), '2026-12', '银代'), /没有待推送/);
  const bid = E.pushCommission(x.at('u-hb-3'), '2026-12', '个险'); const bt = lc.batches.find((q) => q.id === bid)!;
  ok('14 批次归属单一渠道，人数不超过单据人数', bt.channel === '个险' && bt.people <= (D(d1).payload.people ?? 0) && bt.docIds.every((id) => D(id).channel === '个险'));
  identities('14 发放批次'); }
{ mk(); const r = R('S-HB-24'); const m = evalMetrics(S('S-HB-24'), r, TODAY);
  ok('14 零兑现终止方案：实际投入为 0，不显示虚高投产比', m.cost === 0 && roiText(m).value === '—', `cost ${m.cost} ${roiText(m).label} ${roiText(m).value}`);
  const r1 = R('S-HB-01'); const m1 = evalMetrics(S('S-HB-01'), r1, TODAY);
  ok('14 评价实际投入取已兑现净额', m1.cost === r1.settled);
  ok('14 已终止方案出现评价待办', todo1().some((t) => t.key === 'e-S-HB-24')); }
console.log(fails ? `\n${fails} 项失败` : '\n全部通过');
