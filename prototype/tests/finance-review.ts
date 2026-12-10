import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSeed } from '@/mock/lifecycle';
import { USERS } from '@/mock/users';
import { poolRecords } from '@/utils/budgetView';
import { basisRows, docStatus, historicalChecks, monthChecks } from '@/utils/accrualView';

test('预算记录随预算池年度查询，并遵守发送机构权限', () => {
  const { lc } = buildSeed();
  const reviewer = USERS.find((u) => u.id === 'u-hb-4')!;
  const pools = lc.pools.filter((p) => p.orgId === reviewer.orgId && p.year === 2027);
  const records = poolRecords(lc, pools, reviewer);
  assert.ok(records.docs.length);
  assert.ok(records.sync.length);
  for (const item of records.sync.filter((i) => i.docId)) {
    const doc = lc.docs.find((d) => d.id === item.docId)!;
    assert.equal(doc.orgId, reviewer.orgId);
  }
  const expected = records.sync.map((i) => i.id);
  for (const item of lc.ifaces) delete item.poolId;
  assert.deepEqual(poolRecords(lc, pools, reviewer).sync.map((i) => i.id), expected);
  assert.deepEqual(poolRecords(lc, [], reviewer), { docs: [], sync: [] });
});

test('历史预提缺少当时快照时显示缺失，重试后采用最新 SAP 回执', () => {
  const { lc, schemes } = buildSeed();
  const doc = lc.docs.find((d) => d.type === 'accrual' && d.status === 'approved' && d.orgId === 'HB')!;
  const line = doc.payload.accrual![0];
  delete line.cap;
  delete line.settledAt;
  const basis = basisRows(lc, schemes, [line], doc.payload.month!)[0];
  assert.equal(basis.occupied, null);
  assert.equal(basis.settled, null);
  assert.equal(historicalChecks(lc, doc).find((c) => c.title.includes('占用'))?.state, '缺少快照');
  const receipt = lc.ifaces.find((i) => i.docId === doc.id && i.biz === '月度预提')!;
  lc.ifaces.unshift({ ...receipt, id: 'failed', status: '失败' });
  assert.equal(docStatus(lc, doc), '推送失败');
  lc.ifaces.unshift({ ...receipt, id: 'pending', status: '待回执' });
  assert.equal(docStatus(lc, doc), '待回执');
  lc.ifaces.unshift({ ...receipt, id: 'retried', status: '成功' });
  assert.equal(docStatus(lc, doc), '已回写凭证');
  const check = monthChecks(lc, schemes, { orgId: doc.orgId, channel: doc.channel }, doc.payload.month!);
  assert.ok(!check.find((c) => c.key === 'voucher')!.docIds?.includes(doc.id));
  delete doc.payload.voucher;
  assert.equal(docStatus(lc, doc), '已推送');
  lc.ifaces = lc.ifaces.filter((i) => i.docId !== doc.id);
  assert.equal(docStatus(lc, doc), '待推送');
});
