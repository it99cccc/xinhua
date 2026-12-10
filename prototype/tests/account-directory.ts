import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSeed } from '@/mock/lifecycle';
import { ensureBranchTestBudgets } from '@/mock/branchTesting';
import { orgTree, defaultBudgetSubject } from '@/mock/library';
import { PLAN_CHANNELS } from '@/utils/channels';
import { balanceOf } from '@/utils/lc';
import { USERS } from '@/mock/users';
import { activeUser } from '@/utils/effectiveUsers';
import { buildSteps, type Ctx } from '@/utils/engine';
import { handlerChoices } from '@/utils/approval';
import { hasPerm } from '@/utils/guard';
import { pendingAssignments, setUserOff, setUserRole } from '@/utils/sysadmin';

test('岗位变更用于新权限，停用即时阻止新分派，历史办理人和在途单据明确保留', () => {
  const w = buildSeed();
  const c: Ctx = { w, user: USERS.find(u => u.role === 'admin')!, now: '2026-11-30 18:00' };
  // 暂停本渠道的分公司及总部测试审批岗，验证其他渠道不会代办。
  for (const u of USERS.filter(u => u.role === 'deptHead' && u.channel === '团险' && ['HB', 'HQ'].includes(u.orgId))) {
    setUserOff(c, u.id, true, '模拟渠道岗位空缺');
  }
  const absent = buildSteps(c, 'initiation', 'HB', '团险', 10000).find(step => step.role === 'deptHead');
  assert.ok(absent);
  assert.equal(absent.userId, undefined, '跨渠道岗位不得代替缺少的本渠道审批岗');
  const member = USERS.find(u => u.id === 'u-bj-health')!;
  assert.equal(pendingAssignments(w.lc, member.id).length, 0);
  setUserRole(c, member.id, 'budget', '岗位调整');
  assert.equal(activeUser(w.lc, member.id)?.role, 'budget');
  assert.equal(hasPerm(w.lc, member, 'plan.edit'), w.lc.settings.perms.budget.includes('plan.edit'));
  assert.equal(activeUser(w.lc, member.id)?.channel, member.channel);
  const chief = USERS.find(u => u.id === 'u-hb-2')!;
  assert.ok(pendingAssignments(w.lc, chief.id).length > 0);
  assert.throws(() => setUserRole(c, chief.id, 'finance', '岗位调整'), /单据等待/);
  const before = structuredClone(w.lc.docs);
  setUserOff(c, chief.id, true, '离岗');
  assert.equal(activeUser(w.lc, chief.id), undefined);
  assert.equal(hasPerm(w.lc, chief, 'approve'), false);
  assert.ok(!handlerChoices(w.lc, USERS[0]).some(u => u.id === chief.id));
  assert.ok(!buildSteps(c, 'initiation', chief.orgId, '个险', 10000).some(s => s.userId === chief.id));
  assert.deepEqual(w.lc.docs, before);
  setUserOff(c, chief.id, false, '返岗');
  assert.ok(buildSteps(c, 'initiation', chief.orgId, '个险', 10000).some(s => s.userId === chief.id));
});

test('各分公司按渠道有经办和审批人员，两年度预算只补缺且保留历史发生额', () => {
  const { lc } = buildSeed();
  const branches = orgTree.filter(org => org.level === '分公司');
  assert.equal(branches.length, 35);
  assert.equal(new Set(USERS.map(u => u.id)).size, USERS.length);
  const original = structuredClone(lc.entries);
  assert.equal(ensureBranchTestBudgets(lc), true);
  assert.deepEqual(lc.entries.slice(0, original.length), original);
  const scoped = new Set(lc.pools.map(p => [p.orgId, p.channel, p.year, p.subject].join('|')));
  for (const org of branches) {
    for (const role of ['budget', 'finance', 'leader']) assert.ok(USERS.some(u => u.orgId === org.id && u.role === role));
    for (const channel of PLAN_CHANNELS) {
      for (const role of ['handler', 'deptHead']) assert.ok(USERS.some(u => u.orgId === org.id && u.channel === channel && u.role === role));
      for (const subject of Object.values(defaultBudgetSubject)) {
        for (const year of [2026, 2027]) assert.ok(scoped.has([org.id, channel, year, subject].join('|')));
      }
    }
  }
  const pool = lc.pools.find(p => p.id.startsWith('TEST-'))!;
  assert.equal(balanceOf(lc, pool.id).total, 10_000_000);
  lc.entries.find(e => e.poolId === pool.id)!.d.total = 0;
  assert.equal(ensureBranchTestBudgets(lc), false);
  assert.equal(balanceOf(lc, pool.id).total, 0);
});
