/**
 * 组合计算（奖励标准方式“其他方式”）：按计算顺序展示步骤，保存原有运算结构。
 */
import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Alert, Button, Collapse, Dropdown, InputNumber, Select, Space, Typography } from 'antd';
import type { BaseStandard, FormulaNode, FormulaOp, FormulaStandard } from '@/types/scheme';
import { standardText, type MCtx } from '@/utils/describe';
import { formulaDiagnostics, formulaMeasureLabel, formulaMeasureSummaries, formulaOps, formulaSteps, formulaText, usesBase } from '@/utils/formula';
import { TakeChip } from './ConditionBuilder';
import { useMeasureHub, useMeasureUse } from './MeasureHub';

const units = ['元', '比例', '件', '人', '场', '次', '个', '组', '元/件', '元/人', '元/场', '元/次', '元/个', '元/组'];
const actions: Record<FormulaOp, string> = { add: '加上', subtract: '减去', multiply: '乘以', divide: '除以', min: '与另一项取小', max: '与另一项取大' };
const operations = (Object.entries(actions) as [FormulaOp, string][]).map(([value, action]) => ({ value, label: `${formulaOps[value]}  ${action}` }));
const operationMenu = operations.map(({ value, label }) => ({ key: value, label }));
const stepLabel = (number: number) => `第 ${number} 步`;
const amountLabel = '计奖金额 =';
type FormulaEdit = { kind: 'step' | 'operand'; path: string };

function revealControl(id: string) {
  requestAnimationFrame(() => {
    const control = document.getElementById(id);
    control?.scrollIntoView({ block: 'nearest' });
    control?.focus({ preventScroll: true });
  });
}

function replaceNode(tree: FormulaNode, path: string, node: FormulaNode): FormulaNode {
  if (!path) return node;
  if (tree.kind !== 'binary') return tree;
  const side = path[0] === 'L' ? 'left' : 'right';
  return { ...tree, [side]: replaceNode(tree[side], path.slice(1), node) };
}

function appendOperation(node: FormulaNode, op: FormulaOp): FormulaNode {
  return { kind: 'binary', op, left: node, right: { kind: 'number', value: null, unit: op === 'multiply' || op === 'divide' ? '比例' : '元' } };
}

function OperandEditor({ node, change, base, ctx, label, idPrefix, quick = false }: {
  node: Exclude<FormulaNode, { kind: 'binary' }>;
  change: (node: FormulaNode) => void;
  base: boolean;
  ctx: MCtx;
  label: string;
  idPrefix: string;
  quick?: boolean;
}) {
  const hub = useMeasureHub();
  const use = useMeasureUse();
  const measureId = node.kind === 'field' && node.ref.kind === 'measure' ? node.ref.measureId : undefined;
  const useMeasure = (id: string) => change({ kind: 'field', ref: { kind: 'measure', measureId: id } });
  const current = quick && ctx.measures.find(m => m.id === measureId);
  return <>
    {current && <div className="formula-current-measure">{formulaMeasureLabel(current, ctx)}</div>}
    <div className="formula-fields">
      {!quick && <Select id={idPrefix + '-type'} aria-label={label + '类型'} style={{ width: 150, maxWidth: '100%' }} value={node.kind}
        options={[...(base ? [{ value: 'base', label: '原奖励标准金额' }] : []), { value: 'field', label: '使用指标' }, { value: 'number', label: '输入数值' }]}
        onChange={(kind: string) => change(kind === 'base' ? { kind } : kind === 'field' ? { kind, ref: { kind: 'measure', measureId: '' } } : { kind: 'number', value: null, unit: '元' })} />}
      {node.kind === 'field' && <Select
        id={idPrefix + '-indicator'} aria-label={label + '指标'} autoFocus={quick}
        showSearch optionFilterProp="label" placeholder="选择指标" className="formula-measure-select"
        classNames={{ popup: { root: 'formula-measure-options' } }} value={measureId || undefined}
        options={[
          ...ctx.measures.filter(m => m.unitLabel && m.unitLabel !== '是/否').map(m => ({ value: m.id, label: formulaMeasureLabel(m, ctx) + ' · ' + m.unitLabel })),
          ...(hub && !hub.readonly ? [{ value: '__new__', label: '＋ 从指标库选择…' }] : []),
        ]}
        onChange={(id: string) => {
          if (id === '__new__') hub?.openNew(useMeasure, use?.kind === 'reward' ? { ...use, label: '组合计算' } : use);
          else useMeasure(id);
        }} />}
      {measureId && <TakeChip measureId={measureId} onChange={useMeasure} />}
      {node.kind === 'number' && <Space.Compact style={{ maxWidth: '100%' }}>
        <InputNumber id={idPrefix + '-number'} aria-label={label + '数值'} value={node.value} placeholder="数值" onChange={value => change({ ...node, value })} />
        <Select id={idPrefix + '-unit'} aria-label={label + '单位'} style={{ minWidth: 82 }} value={node.unit}
          options={Array.from(new Set([...units, node.unit])).map(unit => ({ value: unit, label: unit === '比例' ? '%' : unit }))}
          onChange={(unit: string) => change({ ...node, unit })} />
      </Space.Compact>}
    </div>
  </>;
}

function QuickNumberEditor({ node, change, close, id }: {
  node: Extract<FormulaNode, { kind: 'number' }>;
  change: (node: FormulaNode) => void;
  close: () => void;
  id: string;
}) {
  return <div className="formula-fields">
    <InputNumber id={id} autoFocus aria-label="快速编辑数值" placeholder="数值" value={node.value}
      onChange={value => change({ ...node, value })} suffix={node.unit === '比例' ? '%' : node.unit} onPressEnter={close} />
    <Button size="small" aria-label="完成数值编辑" onClick={close}>完成</Button>
  </div>;
}

export default function FormulaWorkbench({ value, onChange, ctx, renderBase, readonly = false }: {
  value: FormulaStandard;
  onChange: (value: FormulaStandard) => void;
  ctx: MCtx;
  renderBase?: (base: BaseStandard, update: (base: BaseStandard) => void) => ReactNode;
  readonly?: boolean;
}) {
  const [history, setHistory] = useState<FormulaStandard[]>([]);
  const [forward, setForward] = useState<FormulaStandard[]>([]);
  const [editing, setEditing] = useState<FormulaEdit | null>(null);
  const editorId = useId();
  const location = useLocation();
  const change = (next: FormulaStandard) => {
    setHistory([...history.slice(-39), value]);
    setForward([]);
    onChange(next);
  };
  const { tree } = value;
  const update = (path: string, node: FormulaNode) => {
    if (tree) change({ ...value, tree: replaceNode(tree, path, node) });
  };
  const startFrom = (node: Exclude<FormulaNode, { kind: 'binary' }>, focus: 'indicator' | 'number' | 'type') => {
    change({ ...value, tree: node });
    revealControl(`${editorId}-field--${focus}`);
  };
  const steps = tree ? formulaSteps(tree) : [];
  const numbers = new Map(steps.map(({ path }, index) => [path, index + 1]));
  const { common, labels } = formulaMeasureSummaries(tree, ctx);
  const problems = formulaDiagnostics(value, ctx);
  const requestedFocus = new URLSearchParams(location.search).get('formula');
  const activeFocus = problems.find(problem => problem.focus === requestedFocus)?.focus;
  const locateProblem = useCallback((focus: string) => {
    const [field, path] = focus.split(':', 2);
    const step = field === 'step' ? path : path.slice(0, -1);
    if (readonly) {
      revealControl(field === 'step' || path ? `${editorId}-step-${step}` : `${editorId}-preview`);
    } else if (field === 'structure') {
      revealControl(`${editorId}-start`);
    } else if (field === 'step') {
      setEditing({ kind: 'step', path });
      revealControl(`${editorId}-op-${path}`);
    } else {
      if (path) setEditing(field === 'number' || field === 'indicator' ? { kind: 'operand', path } : { kind: 'step', path: step });
      revealControl(`${editorId}-field-${path}-${field}`);
    }
  }, [editorId, readonly]);
  useEffect(() => {
    if (!activeFocus) return;
    const frame = requestAnimationFrame(() => locateProblem(activeFocus));
    return () => cancelAnimationFrame(frame);
  }, [activeFocus, locateProblem, location.key]);
  const editStep = (path: string) => {
    setEditing({ kind: 'step', path });
    revealControl(`${editorId}-edit-${path}`);
  };
  const operandName = (node: FormulaNode, path: string) => {
    const number = numbers.get(path);
    return number ? stepLabel(number) + '结果' : formulaText(node, ctx, labels);
  };
  const closeOperand = (path: string) => {
    setEditing(null);
    requestAnimationFrame(() => document.getElementById(editorId + '-operand-' + path)?.focus({ preventScroll: true }));
  };
  const operand = (node: FormulaNode, path: string, allowQuick = false) => {
    const name = operandName(node, path);
    if (!readonly && node.kind === 'binary') {
      return <button className="formula-reference" type="button" onClick={() => editStep(path)}>{name}</button>;
    }
    if (!readonly && allowQuick && (node.kind === 'number' || node.kind === 'field')) {
      const open = editing?.kind === 'operand' && editing.path === path;
      return <button type="button" className="formula-reference formula-operand-button"
        id={editorId + '-operand-' + path} aria-label={`编辑 ${name}`} aria-expanded={open}
        onClick={() => setEditing(open ? null : { kind: 'operand', path })}>{name}</button>;
    }
    return <span>{name}</span>;
  };
  const addOperation = (node: FormulaNode, path: string, label: string) => <Dropdown trigger={['click']}
    menu={{ items: operationMenu, onClick: ({ key }) => {
      update(path, appendOperation(node, key as FormulaOp));
      editStep(path);
    } }}>
    <Button size="small">{label}</Button>
  </Dropdown>;

  return <div className="formula-workbench">
    <div className="formula-preview" id={editorId + '-preview'} tabIndex={-1}>
      <Typography.Text strong>计算公式</Typography.Text>
      <div>
        {tree && <><strong className="formula-result-label">{amountLabel}</strong>{' '}</>}
        <span className="formula-expression">{tree ? formulaText(tree, ctx, labels) : value.expression || '尚未设置'}</span>
      </div>
      {!!common.length && <div className="formula-shared-scope">指标共用口径 · {common.join(' · ')}</div>}
      {!tree && !readonly && <div className="formula-fields">
        <Button id={editorId + '-start'} size="small" onClick={() => startFrom({ kind: 'field', ref: { kind: 'measure', measureId: '' } }, 'indicator')}>从指标开始</Button>
        <Button size="small" onClick={() => startFrom({ kind: 'number', value: null, unit: '元' }, 'number')}>从数值开始</Button>
        {value.baseStandard && <Button size="small" onClick={() => startFrom({ kind: 'base' }, 'type')}>引用原奖励标准</Button>}
      </div>}
    </div>
    {!!steps.length && <ol className="formula-steps">
      {steps.map(({ path, node }, index) => {
        const label = stepLabel(index + 1);
        const open = !readonly && editing?.kind === 'step' && editing.path === path;
        const operands = [{ node: node.left, path: path + 'L' }, { node: node.right, path: path + 'R' }];
        const quick = !readonly && editing?.kind === 'operand' ? operands.find(item => item.path === editing.path) : undefined;
        const comparison = node.op === 'min' || node.op === 'max';
        return <li key={path} className={path ? 'formula-step' : 'formula-step formula-final-step'} id={editorId + '-step-' + path} tabIndex={-1}>
          <div className="formula-step-summary">
            <span className="formula-step-number">{label}</span>
            <div className="formula-step-expression">
              {!path && <><strong className="formula-result-label">{amountLabel}</strong>{' '}</>}
              {comparison && <strong>{formulaOps[node.op]}（</strong>}
              {operand(node.left, path + 'L', true)}
              <strong className="formula-operator">{comparison ? '、' : formulaOps[node.op]}</strong>
              {operand(node.right, path + 'R', true)}
              {comparison && <strong>）</strong>}
            </div>
            {!readonly && <Button id={editorId + '-edit-' + path} className="formula-step-edit" type="link" size="small"
              aria-label={open ? `收起${label}` : `编辑${label}`} aria-expanded={open}
              onClick={() => setEditing(open ? null : { kind: 'step', path })}>{open ? '收起' : '编辑'}</Button>}
          </div>
          {quick?.node.kind === 'number' && <div className="formula-step-fields">
            <QuickNumberEditor key={quick.path} node={quick.node} id={`${editorId}-field-${quick.path}-number`}
              close={() => closeOperand(quick.path)} change={next => update(quick.path, next)} />
          </div>}
          {quick?.node.kind === 'field' && <div className="formula-step-fields">
            <OperandEditor key={quick.path} node={quick.node} change={next => update(quick.path, next)} base={false}
              ctx={ctx} label="快速编辑" idPrefix={`${editorId}-field-${quick.path}`} quick />
            <Button className="formula-remove" size="small" onClick={() => closeOperand(quick.path)}>收起指标编辑</Button>
          </div>}
          {open && <div className="formula-step-fields">
            <div className="formula-fields">
              <label htmlFor={editorId + '-op-' + path}>运算</label>
              <Select id={editorId + '-op-' + path} aria-label={label + '运算'} style={{ minWidth: 145 }} value={node.op} options={operations}
                onChange={(op: FormulaOp) => update(path, { ...node, op })} />
            </div>
            {operands.map((item, i) => {
              const itemLabel = `第 ${i + 1} 项`;
              return <div key={item.path} className="formula-operand-fields">
                <div className="formula-operand-label">{itemLabel}</div>
                <div className="formula-fields">
                  {item.node.kind === 'binary' ? operand(item.node, item.path)
                    : <OperandEditor node={item.node} change={next => update(item.path, next)} base={!!value.baseStandard} ctx={ctx}
                      label={label + itemLabel} idPrefix={`${editorId}-field-${item.path}`} />}
                  {item.path.length < 7 && addOperation(item.node, item.path, '添加运算')}
                </div>
              </div>;
            })}
            <Dropdown trigger={['click']} menu={{
              items: operands.map(item => ({ key: item.path, label: <span className="formula-remove-choice">保留 {operandName(item.node, item.path)}</span> })),
              onClick: ({ key }) => {
                const kept = operands.find(item => item.path === key);
                if (kept) update(path, kept.node);
                setEditing(null);
              },
            }}><Button size="small" type="text" className="formula-remove">移除本步运算</Button></Dropdown>
          </div>}
        </li>;
      })}
    </ol>}
    {tree && tree.kind !== 'binary' && !readonly && <div className="formula-single">
      <OperandEditor node={tree} change={next => update('', next)} base={!!value.baseStandard} ctx={ctx} label="计算结果" idPrefix={`${editorId}-field-`} />
    </div>}
    {!readonly && (tree || history.length > 0 || forward.length > 0) && <div className="formula-toolbar">
      {tree && addOperation(tree, '', '＋ 在结果后添加运算')}
      <Space size={4}>
        <Button type="text" size="small" disabled={!history.length} onClick={() => {
          const before = history[history.length - 1];
          setHistory(history.slice(0, -1)); setForward([...forward, value]); setEditing(null); onChange(before);
        }}>撤销</Button>
        <Button type="text" size="small" disabled={!forward.length} onClick={() => {
          const after = forward[forward.length - 1];
          setForward(forward.slice(0, -1)); setHistory([...history, value]); setEditing(null); onChange(after);
        }}>重做</Button>
      </Space>
    </div>}
    {usesBase(tree) && value.baseStandard && <Collapse size="small" style={{ marginTop: 10 }} items={[{ key: 'base', label: '原奖励标准（计算式中引用）',
      children: renderBase ? renderBase(value.baseStandard, baseStandard => change({ ...value, baseStandard })) : standardText(value.baseStandard, ctx).map(line => <div key={line}>{line}</div>),
    }]} />}
    {tree && problems.length > 0 && <Alert type="error" showIcon title="组合计算待修正" description={problems.map(({ text, focus }) => (
      <div key={focus} className="issue-row"><span className="issue-text">{text}</span>
        <Button size="small" type="link" className="issue-go" onClick={() => locateProblem(focus)}>定位</Button>
      </div>
    ))} />}
  </div>;
}
