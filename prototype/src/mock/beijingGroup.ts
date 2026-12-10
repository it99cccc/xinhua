import type { World } from '@/utils/engine';
import savedRecords from './beijingGroupDrafts';
import { BEIJING_ORG } from './users';

// 仅限本次试配的已注明额度，未披露的培训分配额留空。
export function addBeijingBudgetPools(w: World) {
  let changed = false;
  const subject = '11500010 激励推动费';
  for (const [year, amount, note] of [
    [2025, 273400, '北京四季度请示：客户积累14.94万、投标12.4万；培训未列北京额度。'],
    [2026, 981000, '北京职域首月冲刺方案：团体业务部58.86万、健康保险部39.24万。'],
  ] as const) {
    const id = 'P-BJ-GROUP-' + year;
    if (w.lc.pools.some(pool => pool.orgId === BEIJING_ORG && pool.year === year && pool.subject === subject && pool.channel === '团险')) continue;
    w.lc.pools.push({id, orgId:BEIJING_ORG, year, channel:'团险', subject});
    w.lc.entries.push({id:'E-BJ-GROUP-' + year, poolId:id, time:year + '-01-01 00:00', kind:'预算划拨', d:{total:amount}, by:'预算管理系统', note:'年度额度划拨。' + note});
    changed = true;
  }
  return changed;
}

// Records captured after saving through the Beijing handler's normal configuration screens.
export function addBeijingDrafts(w: World) {
  const records = structuredClone(savedRecords);
  for (const master of records.masters) {
    const runtimes = records.runtimes.filter(r => r.masterId === master.id);
    const ids = new Set(runtimes.map(r => r.schemeId));
    if (w.lc.masters.some(m => m.id === master.id) || w.schemes.some(s => ids.has(s.id))) continue;
    w.lc.masters.push(master);
    w.lc.runtimes.push(...runtimes);
    w.schemes.push(...records.schemes.filter(s => ids.has(s.id)));
    if (master.id === 'M-BJ-GROUP-202601') {
      for (const indicator of records.indicators) {
        if (!w.lc.indicators.some(i => i.id === indicator.id)) w.lc.indicators.push(indicator);
      }
    }
  }
}
