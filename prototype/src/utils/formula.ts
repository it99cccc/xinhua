import type { BaseStandard, FieldRef, FormulaNode, FormulaOp, FormulaStandard, Measure, Standard } from '@/types/scheme';
import { conditionText, fieldLabel, fieldUnit, measureName, periodText, plainFilters, rewardMeasurePeriodText, scopeLabelFor, scopeOverridesFor, type MCtx } from './describe';
import { scopeOf } from './fixedRules';

export const formulaOps: Record<FormulaOp, string> = {
  add: '＋', subtract: '−', multiply: '×', divide: '÷', min: '取小', max: '取大',
};

export const normalizeUnit = (unit: string) => unit === '%' || unit === '系数' ? '比例' : unit;

/** 子运算先于引用它的运算。路径只用于定位节点，用户通过步骤序号识别。 */
export function formulaSteps(tree: FormulaNode) {
  const steps: { path: string; node: Extract<FormulaNode, { kind: 'binary' }> }[] = [];
  const visit = (node: FormulaNode, path: string) => {
    if (node.kind !== 'binary') return;
    visit(node.left, path + 'L');
    visit(node.right, path + 'R');
    steps.push({ path, node });
  };
  visit(tree, '');
  return steps;
}

function formulaMeasureParts(measure: Measure, ctx: MCtx) {
  const { scheme, reward, measures } = ctx;
  const filters = plainFilters(measure).filter(c => !c.fixed).map(c => conditionText(c, ctx));
  const name = scheme ? measureName({ ...measure, scopeId: 'self', period: undefined }, measures) : measureName(measure, measures);
  if (!scheme) return { name, qualifiers: filters };
  const scope = scopeLabelFor(measure, scheme, reward?.id);
  const overrides = scopeOverridesFor(measure, scopeOf(scheme, measure.scopeId));
  const period = reward ? rewardMeasurePeriodText(measure, reward, scheme) : periodText(measure.period ?? { mode: 'scheme' }, scheme);
  return { name, qualifiers: [scope, overrides.length ? `${overrides.join('、')}按指标设置` : '', period, ...filters].filter(Boolean) };
}

const qualifiedMeasure = (name: string, qualifiers: string[]) => qualifiers.length ? `${name}〔${qualifiers.join(' · ')}〕` : name;

export function formulaMeasureLabel(measure: Measure, ctx: MCtx): string {
  const { name, qualifiers } = formulaMeasureParts(measure, ctx);
  return qualifiedMeasure(name, qualifiers);
}

/** 在公式预览中集中显示各指标相同的取值口径，差异仍随指标显示。 */
export function formulaMeasureSummaries(tree: FormulaNode | undefined, ctx: MCtx) {
  const ids = new Set(formulaFields(tree).flatMap(ref => ref.kind === 'measure' ? [ref.measureId] : []));
  const parts = ctx.measures.filter(m => ids.has(m.id)).map(m => ({ id: m.id, ...formulaMeasureParts(m, ctx) }));
  const common = parts.length > 1 ? parts[0].qualifiers.filter(q => parts.every(part => part.qualifiers.includes(q))) : [];
  const labels = new Map(parts.map(({ id, name, qualifiers }) => [id, qualifiedMeasure(name, qualifiers.filter(q => !common.includes(q)))]));
  return { common, labels };
}

export function formulaText(node: FormulaNode, ctx?: MCtx, labels?: ReadonlyMap<string, string>): string {
  switch (node.kind) {
    case 'base': return '原奖励标准金额';
    case 'field': {
      const ref = node.ref;
      const measure = ref.kind === 'measure' ? ctx?.measures.find(({ id }) => id === ref.measureId) : undefined;
      return measure && ctx ? labels?.get(measure.id) ?? formulaMeasureLabel(measure, ctx) : fieldLabel(ref, ctx);
    }
    case 'number': return node.value == null ? '待填数值' : node.unit === '比例' ? `${node.value}%` : `${node.value} ${node.unit}`;
    case 'binary': {
      const a = formulaText(node.left, ctx, labels), b = formulaText(node.right, ctx, labels);
      return node.op === 'min' || node.op === 'max'
        ? `${formulaOps[node.op]}（${a}，${b}）`
        : `（${a} ${formulaOps[node.op]} ${b}）`;
    }
  }
}

function binaryUnit(op: FormulaOp, left: string, right: string): string | undefined {
  if (op === 'add' || op === 'subtract' || op === 'min' || op === 'max') return left === right ? left : undefined;
  if (op === 'multiply') {
    if (left === '比例') return right;
    if (right === '比例') return left;
    if (left.endsWith('/' + right)) return left.slice(0, -(right.length + 1));
    if (right.endsWith('/' + left)) return right.slice(0, -(left.length + 1));
    return undefined;
  }
  if (right === '比例') return left;
  if (left === right) return '比例';
  return left && right && !left.includes('/') && !right.includes('/') ? left + '/' + right : undefined;
}

type FormulaField = 'structure' | 'step' | 'number' | 'unit' | 'indicator' | 'type';
type FormulaFocus = `${FormulaField}:${string}`;
interface FormulaDiagnostic { text: string; focus: FormulaFocus }

export function formulaDiagnostics(formula: FormulaStandard, ctx?: MCtx): FormulaDiagnostic[] {
  if (!formula.tree) return [{ text: '请填写组合计算的第一项', focus: 'structure:' }];
  const errors: FormulaDiagnostic[] = [];
  const add = (text: string, field: FormulaField, path: string) => errors.push({ text, focus: `${field}:${path}` });
  const numbers = new Map(formulaSteps(formula.tree).map(({ path }, index) => [path, index + 1]));
  const visit = (node: FormulaNode, path: string, label: string): string | undefined => {
    if (node.kind === 'base') {
      if (!formula.baseStandard) add(label + '缺少原奖励标准', 'type', path);
      return formula.baseStandard ? '元' : undefined;
    }
    if (node.kind === 'number') {
      if (node.value == null || !Number.isFinite(node.value)) add(label + '请输入有效数值', 'number', path);
      if (!node.unit.trim()) add(label + '请选择单位', 'unit', path);
      return normalizeUnit(node.unit);
    }
    if (node.kind === 'field') {
      const unit = normalizeUnit(fieldUnit(node.ref, ctx));
      if (!unit || unit === '是/否') {
        add(label + '请选择可计算的数值指标', 'indicator', path);
        return undefined;
      }
      return unit;
    }
    const step = `第 ${numbers.get(path)} 步`;
    const left = visit(node.left, path + 'L', step + '第 1 项，');
    const right = visit(node.right, path + 'R', step + '第 2 项，');
    if (node.op === 'divide' && node.right.kind === 'number' && node.right.value === 0) add(step + '，除数不能为 0', 'number', path + 'R');
    if (!left || !right) return undefined;
    const unit = binaryUnit(node.op, left, right);
    if (!unit) add(step + `，单位 ${left} 与 ${right} 无法进行此运算`, 'step', path);
    return unit;
  };
  const unit = visit(formula.tree, '', '');
  if (unit && unit !== '元') add(`计算结果单位为${unit}，奖励金额应为元`,
    formula.tree.kind === 'number' ? 'unit' : formula.tree.kind === 'field' ? 'indicator' : 'step', '');
  return errors;
}

export function formulaProblems(formula: FormulaStandard, ctx?: MCtx): string[] {
  return formulaDiagnostics(formula, ctx).map(({ text }) => text);
}

export function usesBase(node?: FormulaNode): boolean {
  return !!node && (node.kind === 'base' || (node.kind === 'binary' && (usesBase(node.left) || usesBase(node.right))));
}

export function activeBaseStandard(standard: Standard): BaseStandard | undefined {
  if (standard.mode !== 'formula') return standard;
  return usesBase(standard.tree) ? standard.baseStandard : undefined;
}

export function formulaFields(node?: FormulaNode): FieldRef[] {
  if (!node) return [];
  if (node.kind === 'field') return [node.ref];
  if (node.kind === 'binary') return [...formulaFields(node.left), ...formulaFields(node.right)];
  return [];
}

export function evalFormula(
  node: FormulaNode, base: number | null, read: (ref: FieldRef) => number | null,
): number | null {
  if (node.kind === 'base') return base;
  if (node.kind === 'field') return read(node.ref);
  if (node.kind === 'number') return node.value == null ? null : normalizeUnit(node.unit) === '比例' ? node.value / 100 : node.value;
  const a = evalFormula(node.left, base, read), b = evalFormula(node.right, base, read);
  if (a == null || b == null) return null;
  switch (node.op) {
    case 'add': return a + b;
    case 'subtract': return a - b;
    case 'multiply': return a * b;
    case 'divide': return b === 0 ? null : a / b;
    case 'min': return Math.min(a, b);
    case 'max': return Math.max(a, b);
  }
}

export function parseFormulaTree(input: string): FormulaNode {
  const root: unknown = JSON.parse(input);
  let count = 0;
  const visit = (value: unknown, depth: number): FormulaNode => {
    if (!value || typeof value !== 'object' || depth > 10 || ++count > 80) throw new Error('计算结构无效或层级过深');
    const current = value as Record<string, unknown>;
    if (current.kind === 'base') return { kind: 'base' };
    if (current.kind === 'number' && typeof current.unit === 'string' && (current.value === null || (typeof current.value === 'number' && Number.isFinite(current.value)))) {
      return { kind: 'number', value: current.value, unit: current.unit };
    }
    if (current.kind === 'field' && current.ref && typeof current.ref === 'object') {
      const ref = current.ref as Record<string, unknown>;
      if (ref.kind === 'measure' && typeof ref.measureId === 'string') return { kind: 'field', ref: { kind: 'measure', measureId: ref.measureId } };
    }
    if (current.kind === 'binary' && typeof current.op === 'string' && Object.prototype.hasOwnProperty.call(formulaOps, current.op)) {
      return { kind: 'binary', op: current.op as FormulaOp, left: visit(current.left, depth + 1), right: visit(current.right, depth + 1) };
    }
    throw new Error('节点须为原计算结果、方案指标、带单位数值或支持的运算');
  };
  return visit(root, 0);
}
