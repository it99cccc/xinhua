import { activeIndicators, commonIndicators, indicators, libParams, libTiers } from '@/mock/library';
import type { IndicatorGate } from '@/types/scheme';
import { conversionProblem, convText, isRestConv } from './caliberRules';
import { conditionText } from './describe';
import { analyzeFormula, type FormulaRef } from './compositeFormula';

export const gateOperators = ['≥', '>', '=', '<', '≤', '≠'] as const;
export function gateBasis(gate: IndicatorGate) {
  if (!gate.reference) {
    const base = indicators.find(i => i.id === gate.indicatorId);
    return base && { id: base.id, name: base.name, unit: base.unit, perf: base.perf, boolean: false, retired: base.retired };
  }
  const ref = gate.reference;
  return { id: gate.indicatorId, name: ref.name, unit: ref.unit, boolean: ref.result === 'bool', retired: false,
    perf: ref.kind === 'common' && indicators.some(i => i.id === ref.commonDef?.source.indicatorId && i.perf) };
}

export function gateProblem(gates: IndicatorGate[] = []) {
  for (const gate of gates) {
    const basis = gateBasis(gate);
    if (!basis || basis.retired) return '请选择可用的门槛判定指标';
    if (basis.boolean && (gate.op !== '=' || (gate.value !== 1 && gate.value !== 0))) return '请选择门槛应当达标还是未达标';
    if (gate.conversions?.length) {
      if (!basis.perf) return '请选择支持保单折算的判定指标';
      const problem = conversionProblem(gate.conversions);
      if (problem) return problem;
    }
    if (!gateOperators.includes(gate.op) || !Number.isFinite(gate.value)) return '请填完整计入门槛';
  }
}

const amountText = (value: number | null) => value == null ? '待填' : value.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 21 });

export function gateText(gates: IndicatorGate[]) {
  return gates.map(gate => {
    const basis = gateBasis(gate);
    const rules = gate.conversions ?? [];
    const summary = rules.map(rule => convText(rule.condition, rule.factor));
    if (rules.length && !rules.some(isRestConv)) summary.push('其余按100%计入');
    const label = (basis?.name ?? '待选指标') + (gate.reference?.version ? ' v' + gate.reference.version : '');
    if (basis?.boolean) return label + (gate.value === 1 ? ' 为达标' : ' 为未达标');
    return label + (summary.length ? '（' + summary.join('，') + '）' : '')
      + ' ' + gate.op + ' ' + amountText(gate.value) + (basis?.unit ?? '');
  }).join(' 且 ');
}

/** 试算输入是每一档的原始业绩；各档相乘后求和，再判断对象是否达标。 */
export function analyzeGates(gates: IndicatorGate[], countPeople = false) {
  const refs = new Map<string, FormulaRef>();
  const predicate = gates.map((gate, index) => {
    const basis = gateBasis(gate);
    if (!basis) return '';
    const ref = (label: string) => {
      let name = label.replace(/[\[【]/g, '「').replace(/[\]】]/g, '」');
      const key = basis.id + '@' + (gate.reference?.version ?? '');
      if (refs.has(name) && refs.get(name)?.id !== key) name += ' · ' + key;
      refs.set(name, { id: key, name, unit: basis.unit, result: basis.boolean ? 'bool' : 'num', kind: gate.reference?.kind ?? 'base', depth: 0 });
      return '[' + name + ']';
    };
    let expr: string;
    if (gate.conversions?.length) {
      const rules = gate.conversions;
      const buckets = [...rules.filter(rule => !isRestConv(rule)), rules.find(isRestConv) ?? { condition: [], factor: 1 }];
      const terms = buckets.map((rule, i) => {
        const condition = rule.condition.map(c => conditionText(c)).join('且').replace(/\[/g, '［').replace(/\]/g, '］');
        const label = (gates.length > 1 ? '门槛' + (index + 1) + ' ' : '') + basis.name + ' · ' + (condition ? (i + 1) + '. ' + condition : '其余保单');
        return ref(label) + ' × ' + rule.factor;
      });
      expr = '(' + terms.join(' + ') + ')';
    } else {
      expr = ref(basis.name);
    }
    if (basis.boolean) return gate.value === 1 ? expr : '如果(' + expr + ', 1, 0) = 0';
    return expr + ' ' + gate.op + ' ' + amountText(gate.value) + (basis.unit === '%' ? '%' : '');
  }).join(' 且 ');
  return analyzeFormula(countPeople ? '人数(' + predicate + ')' : predicate, name => refs.get(name));
}

/** 单边标准档可以直接带入；多个渠道有不同档时分别列示。 */
export function gatePresets(baseId: string, judgedId: string, channel?: string) {
  const judged = activeIndicators.find(i => i.id === judgedId);
  if (!judged) return [];
  const applicable = new Set(commonIndicators.filter(c => c.mode === 'ontology' && c.objects.includes(baseId)).map(c => c.id));
  return libTiers.filter(t => t.min != null && t.max == null && (t.combine === '单一档' || t.combine === '按渠道')
    && t.indicators.some(id => applicable.has(id)) && (!channel || t.channels.some(ch => ch === channel))
    && t.unit.split('/')[0] === judged.unit && (t.anchor + t.note).includes(judged.name)
    && libParams.some(p => p.id === t.param && p.type === '阈值')
    && gateOperators.some(op => op === t.op));
}
