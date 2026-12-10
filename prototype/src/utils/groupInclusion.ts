import type { GroupCriterion, GroupInclusion, Measure, RewardItem, Scheme } from '@/types/scheme';
import { isDirectGroupKey, isPersonKey } from './recordProcessing';
import { analyzeFormula, type FormulaRef } from './compositeFormula';

/** 营业组数：上一版 IDX-23，现行基础本体 B-OR-01 */
export const groupTarget = (m: Measure) => !m.ref && (m.source.indicatorId === 'IDX-23' || m.source.indicatorId === 'B-OR-01');
export const groupScopeText = (rule: Pick<GroupInclusion, 'leaderPolicy'>) =>
  '按直辖营业组分别判断' + (rule.leaderPolicy === 'exclude' ? '，主管不计入组内人数' : rule.leaderPolicy === 'include' ? '，主管与组员适用同一人员条件' : '');

export function blankGroupStep(r: RewardItem, m: Measure) {
  const spec = r.recordProcessing;
  const step = spec?.steps[0];
  return groupTarget(m) && spec?.measureId === m.id && spec.steps.length === 1 && step?.kind === 'countGroup'
    && !step.groupKey && (!step.distinctKey || isPersonKey(step.distinctKey)) && !step.qualifyingMeasure && step.min == null && !step.leaderPolicy;
}

export function inheritedGroupRule(r: RewardItem, m: Measure): GroupInclusion | undefined {
  const spec = r.recordProcessing;
  if (!groupTarget(m) || spec?.measureId !== m.id || spec.steps.length !== 1) return;
  const step = spec.steps[0];
  if (step.kind !== 'countGroup' || !isDirectGroupKey(step.groupKey) || !isPersonKey(step.distinctKey) || !step.qualifyingMeasure) return;
  return { target: { kind: 'measure', measureId: m.id }, groupKey: 'directGroupId', logic: 'and', leaderPolicy: step.leaderPolicy,
    rows: [{ id: step.id, level: 'group', field: { ...step.qualifyingMeasure }, op: '≥', value: step.min }] };
}

// Only a standalone, equivalent personnel count can move. Ordered pipelines remain intact.
export function setGroupRule(r: RewardItem, m: Measure, rule?: GroupInclusion) {
  if ((inheritedGroupRule(r, m) || blankGroupStep(r,m)) && r.recordProcessing) {
    r.recordProcessing.steps = [];
    r.recordProcessing.detailsOnly = true;
    const spec = r.recordProcessing;
    if (!spec.sourceName && !spec.listName && !spec.useResultList) delete r.recordProcessing;
  }
  const others = (r.groupInclusions ?? []).filter((item) => item.target.measureId !== m.id);
  if (rule) others.push(rule);
  if (others.length) r.groupInclusions = others;
  else delete r.groupInclusions;
}

export function groupFormula(rule: GroupInclusion, field: (row: GroupCriterion) => string, unit?: (id: string) => string | undefined) {
  const terms = rule.rows.map(row => {
    const condition = '[' + field(row) + '] ' + row.op + ' ' + (row.value ?? '待填') + (unit?.(row.field.measureId) === '%' ? '%' : '');
    return row.level === 'group' ? condition : '人数(' + condition + ') ' + (row.peopleOp ?? '≥') + ' ' + (row.peopleValue ?? '待填');
  });
  return '组数(' + terms.join(rule.logic === 'and' ? ' 且 ' : ' 或 ') + ')';
}

export function groupProblems(rule: GroupInclusion, scheme: Scheme) {
  if (!rule.rows.length) return ['请添加计入条件'];
  const errors: string[] = [];
  const refs = new Map<string, FormulaRef>();
  rule.rows.forEach((row, i) => {
    const m = scheme.measures.find(item => item.id === row.field.measureId);
    if (!m || m.id === rule.target.measureId) errors.push('第 ' + (i + 1) + ' 条请选择有效的判定指标');
    else refs.set(m.id, { id: m.id, name: m.id, unit: m.unitLabel, kind: 'base', depth: 0 });
    if (row.value == null || !Number.isFinite(row.value)) errors.push('第 ' + (i + 1) + ' 条请填写指标门槛');
    if (row.level === 'people' && (row.peopleValue == null || !Number.isSafeInteger(row.peopleValue) || row.peopleValue < 0))
      errors.push('第 ' + (i + 1) + ' 条请填写非负整数人数');
  });
  if (!errors.length) {
    const result = analyzeFormula(groupFormula(rule, row => row.field.measureId, id => refs.get(id)?.unit), key => refs.get(key));
    errors.push(...result.issues.filter(issue => issue.level === 'error').map(issue => issue.text));
  }
  return errors;
}
