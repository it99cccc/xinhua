import { useState } from 'react';
import { Button, Flex, Input, InputNumber, Modal, Popconfirm, Select, Typography } from 'antd';
import type { GroupCompare, GroupCriterion, GroupInclusion, Measure, RewardItem, Scheme } from '@/types/scheme';
import { useLC, useAct } from '@/store/lifecycle';
import { indicators } from '@/mock/library';
import { measureName } from '@/utils/describe';
import { formulaCandidates, referBase, referIndicator } from '@/utils/indicatorLib';
import { blankGroupStep, groupFormula, groupProblems, groupScopeText, groupTarget, inheritedGroupRule, setGroupRule } from '@/utils/groupInclusion';
import { saveGroupIndicator } from '@/utils/saveGroupIndicator';
import { MeasureThresholds } from './RecordProcessing';
import { newId } from './ConditionBuilder';

const ops: GroupCompare[] = ['≥', '>', '=', '<', '≤'];
const opOptions = ops.map(value => ({ value, label: value }));
function freshRow(): GroupCriterion {
  return { id: newId('gc'), level: 'group', field: { kind: 'measure', measureId: '' }, op: '≥', value: null };
}
export function GroupInclusionEditor({ m, reward, scheme, readonly, update }: {
  m: Measure; reward: RewardItem; scheme: Scheme; readonly: boolean; update: (fn: (draft: Scheme) => void) => void;
}) {
  const { lc, user, can } = useLC();
  const act = useAct();
  const [open, setOpen] = useState(false);
  const [saveName, setSaveName] = useState<string | null>(null);
  const existing = reward.groupInclusions?.find(rule => rule.target.measureId === m.id);
  const inherited = inheritedGroupRule(reward, m);
  const rule = existing ?? inherited;
  if (!groupTarget(m) && !rule) {
    if (m.source.indicatorId !== 'COMPOSITE' || !/^组数\s*[(（]/.test(m.source.formula ?? '')) return null;
    return <div className="group-conditions"><strong>哪些组计入</strong>　沿用指标口径 · {m.source.formula}
      {m.source.groupScope && <div>{groupScopeText(m.source.groupScope)}</div>}</div>;
  }
  if (reward.recordProcessing?.measureId === m.id && reward.recordProcessing.steps.length && !inherited && !existing && !blankGroupStep(reward,m))
    return <div className="group-conditions">哪些组计入　按下方已登记的明细步骤依次核定</div>;
  const candidates = formulaCandidates(lc.indicators.filter(ci => !ci.channel || ci.channel === scheme.basic.channel), user);
  const nameOf = (row: GroupCriterion) => {
    const measure = scheme.measures.find(item => item.id === row.field.measureId);
    return measure ? measureName(measure, scheme.measures) : '待选指标';
  };
  const formula = rule && groupFormula(rule, nameOf, id => scheme.measures.find(item => item.id === id)?.unitLabel);
  const mutate = (fn: (next: GroupInclusion, draft: Scheme) => void) => {
    if (readonly) return;
    update(draft => {
      const r = draft.rewards.find(item => item.id === reward.id);
      const output = draft.measures.find(item => item.id === m.id);
      if (!r || !output) return;
      const next = structuredClone(r.groupInclusions?.find(item => item.target.measureId === m.id) ?? inheritedGroupRule(r, output)
        ?? { target: { kind: 'measure' as const, measureId: m.id }, groupKey: 'directGroupId' as const, logic: 'and' as const, rows: [] });
      fn(next, draft);
      setGroupRule(r, output, next.rows.length ? next : undefined);
    });
  };
  const editRow = (id: string, edit: (row: GroupCriterion, draft: Scheme) => void) => mutate((next, draft) => {
    const row = next.rows.find(item => item.id === id);
    if (row) edit(row, draft);
  });
  const add = () => { mutate(next => next.rows.push(freshRow())); setOpen(true); };
  const save = () => {
    if (!rule || !saveName?.trim()) return;
    const id = act(c => saveGroupIndicator(c,scheme,rule,saveName.trim()), '已保存到指标中心 · 我的指标');
    if (id) setSaveName(null);
  };
  return <div className="group-conditions">
    <Flex align="center" gap={8} wrap><strong>哪些组计入</strong>
      <span>{rule ? groupScopeText(rule) : '沿用指标口径'}</span>
      {!readonly && <Button size="small" type="link" onClick={() => rule ? setOpen(!open) : add()}>{!rule ? '设置计入条件' : open ? '收起条件' : '编辑计入条件'}</Button>}
    </Flex>
    {rule && <div className="group-formula">
      {rule.rows.map((row,i) => {
        const basis = scheme.measures.find(item => item.id === row.field.measureId);
        const condition = nameOf(row) + ' ' + row.op + ' ' + (row.value ?? '待填') + (basis?.unitLabel ?? '');
        return <span key={row.id}>{i ? (rule.logic === 'and' ? '，且' : '，或') : ''}
          {row.level === 'group' ? '全组' + condition : '组内个人' + condition + '的人数 ' + (row.peopleOp ?? '≥') + ' ' + (row.peopleValue ?? '待填') + '人'}</span>;
      })}，该组计入一次。
      <details><summary>查看公式</summary><code>{formula}</code></details>
    </div>}
    {rule && open && !readonly && <Flex vertical gap={9}>
      {rule.rows.length > 1 && <Select aria-label="条件关系" style={{width:150}} value={rule.logic}
        options={[{value:'and',label:'全部满足'},{value:'or',label:'满足任一'}]} onChange={logic => mutate(next => { next.logic = logic; })} />}
      {rule.rows.map((row,i) => {
        const basis = scheme.measures.find(item => item.id === row.field.measureId);
        const choices = candidates.filter(c => c.id !== 'IDX-23' && c.id !== 'B-OR-01' && !lc.indicators.find(ci => ci.id === c.id)?.def.source.formula?.match(/^组数\s*[(（]/) && !(row.level === 'people' && c.org));
        const local = scheme.measures.filter(item => item.id !== m.id && item.scopeId === 'self' && !groupTarget(item)
          && !item.source.formula?.match(/^组数\s*[(（]/)
          && !(row.level === 'people' && indicators.find(base => base.id === item.source.indicatorId)?.category === '组织类'));
        return <Flex className="group-condition-row" align="center" wrap gap={6} key={row.id}>
          <Select aria-label={'第'+(i+1)+'条统计层级'} value={row.level} options={[{value:'group',label:'全组指标'},{value:'people',label:'组内达标人数'}]}
            onChange={level => editRow(row.id, r => { r.level = level; r.field.measureId = ''; r.value = null; })}/>
          <Select aria-label={'第'+(i+1)+'条判定指标'} showSearch optionFilterProp="label" filterSort={(a,b,{searchValue}) => {
              const exact = (label: string) => Number(label.toLowerCase() === searchValue.trim().toLowerCase());
              return exact(b.label) - exact(a.label);
            }} placeholder="选择判定指标" style={{minWidth:190,maxWidth:'100%'}}
            value={basis ? 'current' : undefined} options={[...(basis ? [{value:'current',label:nameOf(row)}] : []),...local.filter(item => item.id !== basis?.id).map(item => ({value:'local:'+item.id,label:measureName(item,scheme.measures)+'（本方案）'})),...choices.map(c => ({value:c.id,label:c.name}))]}
            onChange={id => { if (id === 'current') return; editRow(row.id, (r,draft) => {
              if (id.startsWith('local:')) { r.field.measureId = id.slice(6); return; }
              const ci = lc.indicators.find(x => x.id === id);
              r.field.measureId = ci ? referIndicator(draft,ci,lc.indicators) : referBase(draft,id);
            }); }}/>
          <Select aria-label="指标比较" value={row.op} options={opOptions} onChange={op => editRow(row.id,r => {r.op=op;})}/>
          <InputNumber aria-label="指标门槛" value={row.value} suffix={basis?.unitLabel} onChange={v=>editRow(row.id,r=>{r.value=v;})}/>
          {row.level==='people' && <><span>达标人数</span><Select aria-label="人数比较" value={row.peopleOp??'≥'} options={opOptions} onChange={op=>editRow(row.id,r=>{r.peopleOp=op;})}/>
            <InputNumber aria-label="人数门槛" value={row.peopleValue} min={0} precision={0} suffix="人" onChange={v=>editRow(row.id,r=>{r.peopleValue=v;})}/></>}
          <Popconfirm title="移除这条计入条件？" onConfirm={()=>mutate(next=>{next.rows=next.rows.filter(item=>item.id!==row.id);})}><Button type="text" size="small" danger>移除</Button></Popconfirm>
          {basis && <MeasureThresholds measure={basis} onChange={(id,key,value) => update(draft => {
            const target = draft.measures.find(item => item.id === id);
            if (target && !target.ref) (target.source.params ??= {})[key] = value;
          })}/>}
        </Flex>;
      })}
      {(rule.leaderPolicy || rule.rows.some(row=>row.level==='people'||scheme.measures.find(x=>x.id===row.field.measureId)?.unitLabel==='人')) &&
        <label>主管计数　<Select aria-label="主管计数" allowClear placeholder="未单独指定" value={rule.leaderPolicy} style={{minWidth:180}}
          options={[{value:'include',label:'与组员同条件计入'},{value:'exclude',label:'不计入组内人数'}]} onChange={v=>mutate(next=>{next.leaderPolicy=v;})}/></label>}
      <Flex gap={8}><Button size="small" onClick={add}>添加条件</Button>
        {can('ind.build') && <Button size="small" disabled={groupProblems(rule,scheme).length>0} onClick={()=>setSaveName('')}>另存为指标</Button>}</Flex>
    </Flex>}
    <Modal title="另存为我的指标" open={saveName!==null} onCancel={()=>setSaveName(null)} onOk={save} okButtonProps={{disabled:!saveName?.trim()}}>
      <label>指标名称<Input value={saveName??''} onChange={e=>setSaveName(e.target.value)} maxLength={40}/></label><Typography.Paragraph>{formula}</Typography.Paragraph><Typography.Text type="secondary">本方案专用的组成指标如需复用，将一并存入我的指标。</Typography.Text>
    </Modal>
  </div>;
}
