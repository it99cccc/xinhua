/**
 * 保单筛选中的两项常用条件：保单状态（如须回访成功）、剔除保单（犹豫期撤单、当月退保、自保互保、拆单件）
 * 与产品、险种等同属保单属性，写法为“一键添加、逐行取值”；新建指标与方案“对象与范围 · 保单范围”共用。
 * 指标中已限定的，方案引用后以指标为准；未限定的按方案的保单范围执行。
 */
import { useState, type ReactNode } from 'react';
import { Button, Flex, Select, Tooltip } from 'antd';
import { DeleteOutlined, LockOutlined, PlusOutlined } from '@ant-design/icons';
import type { Condition } from '@/types/scheme';
import { dimensions } from '@/mock/library';
import { EXCLUDE_ITEMS, VISIT_DIM, isExcludeCond, isStatusCond } from '@/utils/indicatorLib';
import type { Carried } from '@/utils/indicatorLib';
import { newId } from './ConditionBuilder';

const mk = (dimensionId: string, op: Condition['op'], value?: unknown): Condition => ({ id: newId('c'), field: { kind: 'dimension', dimensionId }, op, value });

export function usePolicyRules(list: Condition[], onChange: (v: Condition[]) => void, opts: { readonly?: boolean; enabled?: boolean; hideStatus?: boolean } = {}): { rows: ReactNode; chips: ReactNode; rest: Condition[]; setRest: (v: Condition[]) => void } {
  const [exOpen, setExOpen] = useState(false);
  const status = list.find(isStatusCond);
  const ex = list.filter(isExcludeCond);
  const rest = list.filter((c) => c !== status && !isExcludeCond(c));
  const put = (s: Condition | undefined, e: Condition[]) => onChange([...rest, ...(s ? [s] : []), ...e]);
  const showEx = ex.length > 0 || exOpen;
  const ro = !!opts.readonly;
  const rows = status || showEx ? (
    <div className="rule-rows">
      {status && (
        <Flex gap={8} align="center" wrap className="cond-row rule-row">
          <span className="rule-name">保单状态</span><span className="rule-op">属于</span>
          <Select aria-label="保单状态" mode="multiple" style={{ minWidth: 220, flex: '0 1 360px' }} placeholder="选择" value={(status.value as string[] | undefined) ?? []}
            options={(dimensions.find((d) => d.id === VISIT_DIM)?.options ?? []).map((o) => ({ value: o.value, label: o.label }))}
            onChange={(v: string[]) => put({ ...status, value: v }, ex)} />
          {!ro && <Tooltip title="删除条件"><Button type="text" size="small" aria-label="删除保单状态" icon={<DeleteOutlined />} onClick={() => put(undefined, ex)} /></Tooltip>}
        </Flex>
      )}
      {showEx && (
        <Flex gap={8} align="center" wrap className="cond-row rule-row exclude-row">
          <span className="rule-name">剔除保单</span><span className="rule-op">不计入</span>
          <Select aria-label="剔除保单" mode="multiple" style={{ minWidth: 220, flex: '0 1 360px' }} placeholder="选择不计入的保单" value={ex.map((c) => (c.field.kind === 'dimension' ? c.field.dimensionId : ''))}
            options={EXCLUDE_ITEMS.map((x) => ({ value: x.dimensionId, label: x.label }))}
            onChange={(ids: string[]) => put(status, EXCLUDE_ITEMS.filter((x) => ids.includes(x.dimensionId)).map((x) => ex.find((c) => c.field.kind === 'dimension' && c.field.dimensionId === x.dimensionId) ?? mk(x.dimensionId, x.op)))} />
          {!ro && <Tooltip title="删除条件"><Button type="text" size="small" aria-label="删除剔除保单" icon={<DeleteOutlined />} onClick={() => { setExOpen(false); put(status, []); }} /></Tooltip>}
        </Flex>
      )}
    </div>
  ) : null;
  const chips = ro || opts.enabled === false ? null : <>
    {!status && !opts.hideStatus && <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => put(mk(VISIT_DIM, 'in', []), ex)}>保单状态</Button>}
    {!showEx && <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => setExOpen(true)}>剔除保单</Button>}
  </>;
  return { rows, chips, rest, setRest: (v) => onChange([...v, ...(status ? [status] : []), ...ex]) };
}

/** 只读筛选行：指标自带的限定，与可编辑的筛选行同排布；tail 说明生效范围，action 为行尾操作 */
export function CarriedRow({ item, tail, action, merged }: { item: Carried; tail: ReactNode; action?: ReactNode; merged?: boolean }) {
  return (
    <Flex gap={8} align="center" wrap className={`cond-row carried-line${merged ? ' merged' : ''}`}>
      <span className="rule-name locked"><LockOutlined style={{ color: '#9ca3af', marginRight: 6 }} />{item.name}</span>
      <span className="carried-val">{item.rest}</span>
      <Tooltip title={`指标自带：${item.names.join('、')}`}><span className="from">{tail}</span></Tooltip>
      {action}
    </Flex>
  );
}
