import type { PolicyRule } from '@/types/scheme';
import type { Master } from '@/types/lifecycle';
import type { World } from '@/utils/engine';
import { setPolicy } from '@/utils/fixedRules';

export const quarterMasterId = 'M-HEBEI-BANK-Q1-2026';
const yearMasterId = 'M-HEBEI-BANK-2026';
const memberIds = ['S-HEBEI-BANK-Q1-OUTLET', 'S-HEBEI-BANK-Q1-MANAGER'];

export function hebeiPolicy(): PolicyRule {
  return { basis: '承保日', additionalDateWindow: { start: '2026-01-01', end: '2026-01-03', basis: '生效日' },
    coolingCutoff: { days: 20, audience: 'person' } };
}

const annualParts = [
  ['S-HEBEI-BANK-EXCELLENT','持续绩优奖励'],
  ['S-HEBEI-BANK-STAR','持续明星奖励'],
  ['S-HEBEI-BANK-IDA','IDA国际龙奖奖励'],
] as const;

export function setHebeiIdaRelations(s: World['schemes'][number]) {
  const ida = annualParts[2][0];
  const counterparts = annualParts.filter(([id]) => s.id === ida ? id !== ida : id === ida);
  s.settlement.crossSchemePolicy = 'specified';
  s.settlement.crossScheme.push(...counterparts.map(([schemeId,schemeName]) =>
    ({ schemeId, schemeName, relation:'both' as const, note:'IDA国际龙奖与持续绩优或持续明星奖励兼得。' })));
  if (s.masterRules?.crossPrev === 'allBoth') delete s.masterRules.crossPrev;
}

export function setAnnualSharedBudget(master: Master) {
  master.sharedBudgets = [{ id:'annual-performance', name:'持续绩优建设方案总预算', amount:228600, schemeIds:annualParts.map(([id]) => id) }];
}

export function setQuarterSharedBudget(master: Master) {
  master.sharedBudgets = [{ id:'quarter-outlets', name:'一季度期交网点奖励', amount:300000, schemeIds:[...memberIds] }];
}

/** 只升级明确识别的演示配置。按经办人姓名或方案名称猜测到的地方草稿不在本次迁移范围。 */
export function upgradeHebeiPolicyDrafts(w: World) {
  const masters = w.lc.masters.filter(m => m.id === quarterMasterId || m.id === yearMasterId);
  for (const m of masters) {
    const rules = m.rules;
    if (!rules || !['河北银代演示经办', '石磊'].includes(rules.updatedBy ?? '') || rules.version > 2 || !rules.carrier.policy ||
        rules.carrier.policy.basis !== '承保日' || Object.keys(rules.carrier.policy).some(key => key !== 'basis')) continue;
    const children = w.schemes.filter(s => w.lc.runtimes.some(rt => rt.masterId === m.id && rt.schemeId === s.id));
    if (!children.length || children.some(s => s.status !== 'draft' || s.masterRules?.overrides.policy)) continue;
    if (m.periodStart !== '2026-01-01' || m.periodEnd !== (m.id === yearMasterId ? '2026-12-31' : '2026-03-31')) continue;
    setPolicy(rules.carrier, hebeiPolicy());
    rules.version++;
  }
  const annual = masters.find(item => item.id === yearMasterId);
  if (annual) {
    const children = annualParts.map(([id]) => w.schemes.find(s => s.id === id &&
      w.lc.runtimes.some(rt => rt.schemeId === id && rt.masterId === annual.id)));
    if (annual.sharedBudgets === undefined && children.every(s => s?.status === 'draft' && s.basic.budgetAmount == null && !s.basic.budgetUnlimited))
      setAnnualSharedBudget(annual);
    for (const s of children) {
      if (!s || s.status !== 'draft' || s.updatedAt !== annual.createdAt) continue;
      if (s.id !== 'S-HEBEI-BANK-IDA' && !s.pending.some(p => p.id === 'quarter-comparison') &&
          s.rewards.some(r => r.id === 'quarters' && r.standard.mode === 'conditional' && r.standard.pick === 'all') &&
          s.settlement.relations.some(rel => rel.a === 'quarters' && rel.b === 'year' && rel.relation === 'highest'))
        s.pending.push({ id:'quarter-comparison',kind:'business',path:'settlement.relations',text:'现按四季度实得奖励合计与年度奖励择高配置；原文未说明比较期间及补发、扣回方式，请业务部门核定。' });
      if (s.settlement.crossScheme.some(c => !c.master)) continue;
      if (s.settlement.crossSchemePolicy === 'allBoth' || (s.settlement.crossSchemePolicy === 'specified' && s.masterRules?.crossPrev === 'allBoth'))
        setHebeiIdaRelations(s);
    }
  }
  const m = masters.find(item => item.id === quarterMasterId);
  if (!m) return;
  const outlet = w.schemes.find(s => s.id === memberIds[0] && s.status === 'draft');
  const originalRelation = outlet?.settlement.crossScheme;
  if (outlet && outlet.updatedAt === m.createdAt && outlet.settlement.crossSchemePolicy == null && originalRelation?.length === 1 &&
      originalRelation[0].schemeName === '月度期交大单件数奖励' && originalRelation[0].relation === 'both' &&
      originalRelation[0].note === '原文明确兼得')
    outlet.settlement.crossSchemePolicy = 'specified';
  const manager = w.schemes.find(s => s.id === memberIds[1] && s.status === 'draft');
  const managedScope = manager?.participants.scopes.find(sc => sc.id === 'bank-outlets');
  if (manager?.participants.population.mode === 'list' && manager.participants.population.listName === '营业部经理及总监直辖部负责人核定名单'
      && managedScope?.relation === 'outlet' && Object.keys(managedScope).length === 2 &&
      manager.rewards.length === 1 && manager.rewards[0].id === 'award' && manager.rewards[0].recordProcessing?.steps[0]?.id === 'existing') {
    managedScope.relation = 'ownTeam';
    managedScope.level = '营业部';
  }
  if (m.sharedBudgets !== undefined) return;
  const children = memberIds.map(id => w.schemes.find(s => s.id === id));
  if (children.every(s => s?.status === 'draft' && s.basic.budgetAmount == null && !s.basic.budgetUnlimited &&
      w.lc.runtimes.some(rt => rt.schemeId === s.id && rt.masterId === m.id && rt.reserved === 0 && rt.occupied === 0)))
    setQuarterSharedBudget(m);
}
