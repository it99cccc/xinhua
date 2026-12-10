/**
 * 复合指标的公式编辑（指标构建界面使用）
 *  - 公式框：输入“[”联想指标；也可用下方按钮插入指标、符号与函数
 *  - 实时校验：写法、单位、层级问题逐条提示，并给出改法
 *  - 口径说明：系统按公式生成中文读法，供核对
 *  - 代入试算：填写示例值核对公式是否符合预期（示例值不保存）
 */
import { useMemo, useRef, useState } from 'react';
import { Button, Dropdown, Flex, InputNumber, Mentions, Select, Space, Tag, Typography } from 'antd';
import { BookOutlined, DownOutlined, CheckCircleFilled, CloseCircleFilled, DeleteOutlined, ExclamationCircleFilled, InfoCircleOutlined, PlusOutlined } from '@ant-design/icons';
import { DETAIL_COUNTS, FORMULA_FUNCS, FORMULA_TEMPLATES, type FormulaCategory, type DetailLevel, type EntityValues, evalFormula, type FormulaAnalysis, type FormulaVar, type TrialPerson } from '@/utils/compositeFormula';

import { BuilderIndicatorPicker } from './BuilderIndicatorPicker';
import type { CatalogIndicator } from '@/utils/indicatorLib';

const SYMBOLS: { show: string; insert: string; tip: string }[] = [
  { show: '＋', insert: ' ＋ ', tip: '加' }, { show: '－', insert: ' － ', tip: '减' }, { show: '×', insert: ' × ', tip: '乘' }, { show: '÷', insert: ' ÷ ', tip: '除' },
  { show: '(', insert: '(', tip: '左括号' }, { show: ')', insert: ')', tip: '右括号' },
  { show: '≥', insert: ' ≥ ', tip: '不低于' }, { show: '≤', insert: ' ≤ ', tip: '不超过' }, { show: '＞', insert: ' ＞ ', tip: '高于' }, { show: '＜', insert: ' ＜ ', tip: '低于' }, { show: '＝', insert: ' ＝ ', tip: '等于' },
  { show: '≠', insert: ' ≠ ', tip: '不等于' },
  { show: '且', insert: ' 且 ', tip: '两个条件同时满足' }, { show: '或', insert: ' 或 ', tip: '两个条件满足其一' },
];

type Choice = { name: string; text: string; help: string; back?: number };
function paletteItems(category: FormulaCategory | '示例'): Choice[] {
  if (category === '示例') return FORMULA_TEMPLATES.map(t => ({ name: t.label, text: t.text, help: t.note }));
  const symbols = SYMBOLS.filter(s => (['＋','－','×','÷','(',')'].includes(s.show) ? '运算' : '条件') === category)
    .map(s => ({ name: s.show, text: s.insert, help: s.tip }));
  return [...symbols, ...FORMULA_FUNCS.filter(f => f.category === category).map(f => ({
    name: f.name, text: f.insert, help: f.usage.split('：').pop() ?? f.usage,
    back: f.insert.length - f.insert.indexOf('(') - 1,
  }))];
}

export function FormulaEditor(props: { value: string; onChange: (v: string) => void; catalog: CatalogIndicator[]; analysis: FormulaAnalysis }) {
  const { value, onChange, catalog, analysis: a } = props;
  const box = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const [picking, setPicking] = useState(false);
  const candidates = useMemo(() => catalog.filter(r => !r.unavailable), [catalog]);
  const area = () => box.current?.querySelector('textarea') ?? null;
  /** 在光标处插入；caretBack 为插入后光标回退的字符数（函数插入后停在括号内） */
  const insert = (text: string, caretBack = 0) => {
    const el = area();
    const s = el ? el.selectionStart : value.length; const e = el ? el.selectionEnd : value.length;
    onChange(value.slice(0, s) + text + value.slice(e));
    const pos = s + text.length - caretBack;
    window.setTimeout(() => { const t = area(); if (t) { t.focus(); t.setSelectionRange(pos, pos); } }, 0);
  };
  const options = useMemo(() => (['custom','common','base'] as const).flatMap(kind => candidates.filter(c => c.kind === kind &&
    [c.name,c.id,c.code,c.alias ?? ''].join(' ').toLowerCase().includes(search.trim().toLowerCase())).slice(0, 15)).map((c) => ({
    // 选中后连同右方括号一并写入（组件的分隔符会加在指标前面，不能用作右括号）
    value: `${c.name}]`, key: c.id,
    label: <Flex justify="space-between" gap={16} style={{ minWidth: 300 }}><span>{c.name}</span><Typography.Text type="secondary" style={{ fontSize: 12 }}>{c.from}{c.unit ? ` · ${c.unit}` : ''}</Typography.Text></Flex>,
  })), [candidates, search]);
  /** 未找到的指标：给出名称相近的候选，一键替换 */
  const near = (name: string) => candidates.filter((c) => c.name.includes(name) || name.includes(c.name) || (name.length >= 2 && c.name.includes(name.slice(0, 2)))).slice(0, 4);
  const replaceRef = (from: string, to: string) => onChange(value.split(`[${from}]`).join(`[${to}]`).split(`【${from}】`).join(`[${to}]`));
  const errors = a.issues.filter((x) => x.level === 'error'); const warns = a.issues.filter((x) => x.level === 'warn'); const tips = a.issues.filter((x) => x.level === 'tip');

  return (
    <div className="formula-editor">
      <div ref={box}>
        <Mentions aria-label="计算公式" prefix={['[', '【']} split="" autoSize={{ minRows: 3, maxRows: 8 }} value={value} onChange={onChange}
          placeholder="输入“[”选择指标，如：组数(人数([FYC] ≥ 3000) ≥ 3)" options={options} filterOption={false} onSearch={(t) => setSearch(t)}
          validateSearch={(t) => !/[\]】\n]/.test(t)} notFoundContent="没有名称相符的指标" />
      </div>
      <div className="formula-bar" role="group" aria-label="公式工具">
        <Button size="small" icon={<PlusOutlined />} onClick={() => setPicking(true)}>插入指标</Button>
        {picking && <BuilderIndicatorPicker catalog={catalog} purpose="formula" onClose={() => setPicking(false)}
          onPick={item => { setPicking(false); insert(`[${item.name}]`); }} />}
        {(['计数','运算','条件','数值处理','期间','示例'] as const).map(category => {
          const choices = paletteItems(category);
          return <Dropdown key={category} trigger={['click']} placement="bottomLeft" autoFocus
            menu={{ className: 'formula-choice-menu', items: choices.map(choice => ({
              key: choice.name, label: <span className="formula-choice"><strong>{choice.name}</strong><small>{choice.help}</small></span>
            })), onClick: ({key}) => {
              const choice = choices.find(item => item.name === key);
              if (choice) insert(choice.text, choice.back);
            } }}>
            <Button type="text" size="small" aria-label={category} aria-haspopup="menu" className={category === '示例' ? 'formula-examples' : undefined}>
              {category === '示例' && <BookOutlined />}{category}<DownOutlined className="formula-chevron" />
            </Button>
          </Dropdown>;
        })}
      </div>

      {!a.empty && (
        <div className="formula-status" role="status">
          {errors.map((x) => <div key={x.text} className="formula-issue error"><CloseCircleFilled />{x.text}</div>)}
          {a.unknown.map((name) => { const list = near(name); return list.length ? (
            <Flex key={name} gap={6} wrap align="center" className="formula-issue">
              <span style={{ color: '#6b7280' }}>「{name}」可改为：</span>
              {list.map((c) => <Button key={c.id} size="small" onClick={() => replaceRef(name, c.name)}>{c.name}</Button>)}
            </Flex>
          ) : null; })}
          {warns.map((x) => <div key={x.text} className="formula-issue warn"><ExclamationCircleFilled />{x.text}</div>)}
          {a.ok && (
            <div className="formula-read">
              <Flex gap={8} align="center" wrap style={{ marginBottom: 4 }}>
                <span className="formula-ok"><CheckCircleFilled /> 公式可用</span>
                <Tag variant="filled" color="blue" style={{ marginInlineEnd: 0 }}>{a.result === 'bool' ? '结果：是否达标' : `结果：数值${a.unit ? `（${a.unit}）` : ''}`}</Tag>
                {a.refs.map((r) => <Tag key={r.name} variant="filled" style={{ marginInlineEnd: 0 }}>{r.name} · {r.from}{r.unit ? ` · ${r.unit}` : ''}</Tag>)}
              </Flex>
              <div><span className="def-label">口径说明</span>{a.text}</div>
            </div>
          )}
          {tips.map((x) => <div key={x.text} className="formula-issue tip"><InfoCircleOutlined />{x.text}</div>)}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 代入试算                                                             */
/* ------------------------------------------------------------------ */

const GROUPS = ['A组', 'B组', 'C组'];
const num = (v: number | null | undefined) => (v == null ? undefined : v);

export function FormulaTrial({ analysis: a, onApply }: { analysis: FormulaAnalysis; onApply?: (value: number) => void }) {
  const [top, setTop] = useState<Record<string, number | null>>({});
  const [detailVals, setDetailVals] = useState<Partial<Record<DetailLevel, EntityValues>>>(() =>
    Object.fromEntries(DETAIL_COUNTS.map(c => [c.level, { [c.label + '1']: {}, [c.label + '2']: {} }])));
  const [groupVals, setGroupVals] = useState<Record<string, Record<string, number | null>>>({});
  const [standaloneGroups, setStandaloneGroups] = useState<string[]>(['A组','B组']);
  const [persons, setPersons] = useState<TrialPerson[]>(() => ['人员1', '人员2', '人员3', '人员4'].map((name, i) => ({ name, group: GROUPS[i < 2 ? 0 : 1], vals: {} })));
  if (!a.ok) return <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>公式填写无误后，可在这里填入示例值核对计算结果。</Typography.Text>;
  const needPersons = a.uses.persons; const needGroups = a.uses.groups;
  const list = needPersons ? persons : [];
  const groups = needGroups && !needPersons ? standaloneGroups : [...new Set(list.map((p) => p.group))];
  const unitOfVar = (name: string) => a.refs.find((r) => r.name === name)?.unit ?? '';
  const res = evalFormula(a, { top, groupVals: Object.fromEntries(groups.map(g => [g, groupVals[g] ?? {}])), detailVals, persons: needGroups ? list : list.map((p) => ({ ...p, group: GROUPS[0] })) }, unitOfVar);
  const cell = (v: FormulaVar, val: number | null | undefined, set: (n: number | null) => void, label: string) => v.result === 'bool'
    ? <Select aria-label={label} size="small" style={{ width: 128 }} value={num(val)} onChange={set} options={[{ value: 1, label: '达标' }, { value: 0, label: '未达标' }]} placeholder="请选择" />
    : (
    <InputNumber aria-label={label} size="small" style={{ width: 128 }} value={num(val)} onChange={set} suffix={v.unit || undefined} placeholder="示例值" />
  );
  const setPerson = (i: number, patch: Partial<TrialPerson>) => setPersons(persons.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  return (
    <div className="formula-trial">
      {a.vars.top.length > 0 && (
        <Flex gap={12} wrap align="center" style={{ marginBottom: 8 }}>
          {a.vars.top.map((v) => <Space key={v.key} size={6}><span>{v.label}</span>{cell(v, top[v.key], (n) => setTop({ ...top, [v.key]: n }), v.label)}</Space>)}
        </Flex>
      )}
      {a.uses.details.map(level => {
        const entity = DETAIL_COUNTS.find(c => c.level === level)!;
        const rows = detailVals[level] ?? {};
        const update = (next: EntityValues) => setDetailVals(prev => ({ ...prev, [level]: next }));
        return <div key={level} className="formula-sample">
          <table className="trial-table"><thead><tr><th>{entity.key}</th>{a.vars[level].map(v => <th key={v.key}>{v.label}</th>)}<th /></tr></thead>
          <tbody>{Object.entries(rows).map(([id, vals]) => <tr key={id}><td>{id}</td>{a.vars[level].map(v =>
            <td key={v.key}>{cell(v, vals[v.key], n => update({ ...rows, [id]: { ...vals, [v.key]: n } }), id + v.label)}</td>)}
            <td><Button type="text" size="small" aria-label={'移除' + id} icon={<DeleteOutlined />} onClick={() => update(Object.fromEntries(Object.entries(rows).filter(([key]) => key !== id)))} /></td></tr>)}</tbody></table>
          <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => {
            let index = 1;
            while (rows[entity.label + index]) index++;
            update({ ...rows, [entity.label + index]: {} });
          }}>添加{entity.label}</Button>
        </div>;
      })}
      {needGroups && (a.vars.group.length > 0 || !needPersons) && (
        <table className="trial-table"><thead><tr><th>营业组</th>{a.vars.group.map((v) => <th key={v.key}>{v.label}</th>)}{!needPersons && <th />}</tr></thead>
          <tbody>{groups.map((g) => <tr key={g}><td>{g}</td>{a.vars.group.map((v) => <td key={v.key}>{cell(v, groupVals[g]?.[v.key], (n) => setGroupVals({ ...groupVals, [g]: { ...(groupVals[g] ?? {}), [v.key]: n } }), `${g} ${v.label}`)}</td>)}{!needPersons && <td><Button size="small" type="text" aria-label={'移除'+g} icon={<DeleteOutlined />} onClick={() => setStandaloneGroups(groups.filter(id => id !== g))} /></td>}</tr>)}</tbody>
        </table>
      )}
      {needPersons && (
        <table className="trial-table"><thead><tr><th>人员</th>{needGroups && <th>所属营业组</th>}{a.vars.person.map((v) => <th key={v.key}>{v.label}</th>)}<th /></tr></thead>
          <tbody>{persons.map((p, i) => (
            <tr key={i}><td>{p.name}</td>
              {needGroups && <td><Select aria-label={`${p.name} 所属营业组`} size="small" style={{ width: 90 }} value={p.group} options={GROUPS.map((g) => ({ value: g, label: g }))} onChange={(g) => setPerson(i, { group: g })} /></td>}
              {a.vars.person.map((v) => <td key={v.key}>{cell(v, p.vals[v.key], (n) => setPerson(i, { vals: { ...p.vals, [v.key]: n } }), `${p.name} ${v.label}`)}</td>)}
              <td>{persons.length > 1 && <Button size="small" type="text" aria-label="删除人员" icon={<DeleteOutlined />} onClick={() => setPersons(persons.filter((_, k) => k !== i))} />}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <Flex gap={12} align="center" wrap style={{ marginTop: 8 }}>
        {needGroups && !needPersons && <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => {
          let i = 1;
          while (groups.includes('营业组'+i)) i++;
          setStandaloneGroups([...groups,'营业组'+i]);
        }}>添加营业组</Button>}
        {needPersons && <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => setPersons([...persons, { name: `人员${persons.length + 1}`, group: persons[persons.length - 1]?.group ?? GROUPS[0], vals: {} }])}>添加人员</Button>}
        <span className="trial-result">{res?.error ? <Typography.Text type="danger">{res.text}</Typography.Text> : res ? <>试算结果：<b>{res.text}</b></> : <Typography.Text type="secondary">填齐示例值后显示试算结果</Typography.Text>}</span>
        {onApply && <Button size="small" disabled={res?.value == null || !!res.error} onClick={() => { if (res?.value != null && !res.error) onApply(res.value); }}>代入本次试算</Button>}
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>示例值仅用于核对公式，不保存。</Typography.Text>
      </Flex>
    </div>
  );
}
