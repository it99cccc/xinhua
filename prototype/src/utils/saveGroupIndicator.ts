import type { GroupInclusion, Scheme } from '@/types/scheme';
import { indicators } from '@/mock/library';
import { BizError, type Ctx } from './engine';
import { measureName } from './describe';
import { groupFormula, groupProblems } from './groupInclusion';
import { blankComposite, defKey, defOfMeasure, formulaCandidates, isBareDef, saveIndicator } from './indicatorLib';

/** useAct runs this entire operation in one transaction, including any private component indicators. */
export function saveGroupIndicator(c: Ctx, scheme: Scheme, rule: GroupInclusion, name: string) {
  const problems = groupProblems(rule, scheme);
  if (problems.length) throw new BizError(problems.join('，'));
  const names = new Map<string, string>();
  const pinned: Record<string, string> = {};
  const library = c.w.lc.indicators;
  for (const row of rule.rows) {
    const m = scheme.measures.find(item => item.id === row.field.measureId)!;
    if (names.has(m.id)) continue;
    if (m.ownTime || m.ownProduct || (m.period && m.period.mode !== 'scheme') || m.scopeId !== 'self')
      throw new BizError('该组成指标含方案专用期间或范围，请先核对其可复用口径。');
    const def = defOfMeasure(m);
    const available = formulaCandidates(library.filter(ci => !ci.channel || ci.channel === scheme.basic.channel), c.user);
    const base = indicators.find(i => i.id === m.source.indicatorId);
    const match = available.find(ref => ref.kind === 'base'
      ? ref.id === base?.id && isBareDef(def)
      : library.some(ci => ci.id === ref.id && defKey(ci.def) === defKey(def) && !Object.keys(ci.paramRefs ?? {}).length));
    const locked = m.ref && library.find(ci => ci.id === m.ref?.id && ci.version === m.ref.version && available.some(ref => ref.id === ci.id));
    if (locked || match) { names.set(m.id, (locked || match)!.name); continue; }
    // 方案里已直接引用的上一版基础指标（已停用）：沿用原引用，按编码登记为组成指标
    if (base?.retired && !m.ref && isBareDef(def) && !base.params?.length) { names.set(m.id, base.name); pinned[base.name] = base.id; continue; }
    if (m.ref || base?.params?.some(p => p.type === 'measure') || !base)
      throw new BizError('组成指标含版本或指标依赖，请先在指标中心确认对应口径。');
    const childName = measureName(m,scheme.measures);
    saveIndicator(c, { name: childName, def, level: 'mine', channel: scheme.basic.channel });
    if (!formulaCandidates(library,c.user).some(ref => ref.name === childName && ref.kind === 'custom'))
      throw new BizError('组成指标名称无法用于公式，请在指标中心确认其名称。');
    names.set(m.id,childName);
  }
  const def = blankComposite();
  def.source.formula = groupFormula(rule, row => names.get(row.field.measureId)!, id => scheme.measures.find(x => x.id === id)?.unitLabel);
  if (Object.keys(pinned).length) def.source.formulaRefs = pinned;
  def.source.groupScope = { groupKey: rule.groupKey, ...(rule.leaderPolicy ? { leaderPolicy: rule.leaderPolicy } : {}) };
  def.unitLabel = '个';
  return saveIndicator(c,{ name, def, level:'mine', channel:scheme.basic.channel });
}
