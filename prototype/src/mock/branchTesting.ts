import type { LCState, User } from '@/types/lifecycle';
import { defaultBudgetSubject, orgTree } from './library';
import { PLAN_CHANNELS, channelDisplayName } from '@/utils/channels';

// 名录核对来源：https://www.newchinalife.com/spage/cn/contactUs/ 。沿用机构树的历史编号。
const branches = orgTree.filter(org => org.level === '分公司');

export function completeTestDirectory(existing: User[]): User[] {
  const users = [...existing];
  const add = (org: typeof orgTree[number], role: User['role'], title: string, department: string, channel?: User['channel']) => {
    if (users.some(u => u.orgId === org.id && u.role === role && u.channel === channel)) return;
    const line = channel ? channelDisplayName(channel) : '';
    users.push({
      id: ['test', org.id, role, channel].filter(Boolean).join('-'),
      orgId: org.id, role, channel, name: org.name.replace(/分公司$/, '') + line + title + '（测试）',
      dept: org.name + department,
    });
  };
  for (const org of branches) {
    for (const channel of PLAN_CHANNELS) {
      const dept = channelDisplayName(channel) + '渠道';
      add(org, 'handler', '经办', dept, channel);
      add(org, 'deptHead', '负责人', dept, channel);
    }
    add(org, 'budget', '预算', '财务部');
    add(org, 'finance', '财务', '财务部');
    add(org, 'leader', '负责人', '总经理室');
  }
  const hq = orgTree.find(org => org.level === '总公司')!;
  for (const channel of PLAN_CHANNELS) add(hq, 'deptHead', '负责人', channelDisplayName(channel) + '渠道', channel);
  return users;
}

const testAllocation = 10_000_000;
export function ensureBranchTestBudgets(lc: Pick<LCState, 'pools' | 'entries'>) {
  const key = (p: LCState['pools'][number]) => [p.orgId, p.year, p.channel, p.subject].join('|');
  const existing = new Map(lc.pools.map(pool => [key(pool), pool]));
  const posted = new Set(lc.entries.map(entry => entry.poolId));
  const subjects = new Set(Object.values(defaultBudgetSubject));
  const before = lc.entries.length;
  for (const org of branches) for (const channel of PLAN_CHANNELS) {
    for (const year of [2026, 2027]) for (const subject of subjects) {
      const id = ['TEST', org.id, year, channel, subject.split(' ')[0]].join('-');
      const candidate = { id, orgId: org.id, year, channel, subject };
      const pool = existing.get(key(candidate)) ?? candidate;
      if (pool === candidate) {
        lc.pools.push(pool);
        existing.set(key(pool), pool);
      }
      if (posted.has(pool.id)) continue;
      lc.entries.push({ id: 'E-' + id, poolId: pool.id, time: '2026-11-30 00:00', kind: '预算划拨',
        d: { total: testAllocation }, by: 'Demo测试', note: '全分公司试配模拟额度' });
      posted.add(pool.id);
    }
  }
  return before !== lc.entries.length;
}
