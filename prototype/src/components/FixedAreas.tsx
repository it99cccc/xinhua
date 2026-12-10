/**
 * 业绩认定（对象与范围 · 统计期间与业绩认定，全方案一份）
 *   业绩归属日期：保单按哪个日期判断是否落在统计期间内，选项取自指标库“期间基准类型”。
 *   日期要求：一行一条“哪个日期＋什么要求”。日期取自指标库的业绩日期字段；要求可以是按统计月滚动的截止
 *   （统计月次月 N 日前）、固定日期前、固定日期起、指定区间。常用的客户签收截止、回单录入截止一键添加。
 *   对本方案全部业绩统计生效（保费、FYC、件数及按 FYC 判定的人力）；哪些保单算数、如何折算属于指标口径，在指标中心定义。
 * 取值保存在 scheme.policy（截止以节点形式保存，其余为条件），由 utils/fixedRules.ts 展开为指标的时间筛选。
 */
import { PolicyDateExceptions } from './PolicyDateExceptions';
import type { ReactNode } from 'react';
import { Button, DatePicker, Flex, InputNumber, Select, Space, Tooltip, Typography } from 'antd';
import { DeleteOutlined, InfoCircleOutlined, PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Condition, PolicyRule, Scheme } from '@/types/scheme';
import { dimensions } from '@/mock/library';
import { DATE_DIMENSIONS } from '@/utils/indicatorLib';
import { PERIOD_BASIS } from '@/utils/labels';
import { type DeadlineValue, RECEIPT_DIM, SIGN_DIM, deadlineSubject, milestoneKind, policyApplies, policyDeadlines, setDeadlineFor, setPolicy } from '@/utils/fixedRules';
import { useLocked } from './ConditionBuilder';

function Row({ label, tip, children }: { label: string; tip?: string; children: ReactNode }) {
  return (
    <Flex gap={12} align="flex-start" className="fixed-row">
      <div className="fixed-label">{label}{tip && <Tooltip title={tip}><InfoCircleOutlined style={{ marginLeft: 4, color: '#9ca3af' }} /></Tooltip>}</div>
      <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
    </Flex>
  );
}

/** 业绩归属日期的可选项：指标库“期间基准类型”中适用于保单业绩的取值 */
export const BASIS_OPTIONS = PERIOD_BASIS.filter((x) => x.code === 'D04-27' || x.value === '生效日').map((x) => ({ value: x.value, label: x.value === '预收日' ? '预收日期' : x.label }));

type Mode = 'monthly' | 'before' | 'after' | 'between' | 'eq';
const MODE_LABEL: Record<Mode, string> = { monthly: '按统计月滚动截止', before: '固定日期前', after: '固定日期起', between: '指定区间内', eq: '等于' };
const DATE_IDS = Object.keys(DATE_DIMENSIONS);
const dimOf = (id: string) => dimensions.find((d) => d.id === id);
/** 该日期字段支持的要求方式 */
const modesOf = (id: string): Mode[] => { const ops = dimOf(id)?.operators ?? []; return [...(ops.includes('lte') ? ['monthly', 'before'] as Mode[] : []), ...(ops.includes('gte') ? ['after'] as Mode[] : []), ...(ops.includes('between') ? ['between'] as Mode[] : []), ...(ops.includes('eq') ? ['eq'] as Mode[] : [])]; };
const condMode = (c: Condition): Mode => (c.op === 'lte' ? 'before' : c.op === 'gte' ? 'after' : c.op === 'between' ? 'between' : 'eq');
const condDim = (c: Condition) => (c.field.kind === 'dimension' ? c.field.dimensionId : '');
let seq = 0;

interface Req { key: string; dim: string; mode: Mode; node?: Scheme['basic']['milestones'][number]; cond?: Condition }

export function TimeRuleForm({ scheme, update }: { scheme: Scheme; update: (fn: (s: Scheme) => void) => void }) {
  const locked = useLocked();
  const p: PolicyRule = scheme.policy ?? { basis: null };
  const perf = scheme.measures.filter((m) => policyApplies(m.source.indicatorId)).length;
  const keepIf = (next: PolicyRule) => (next.additionalDateWindow || next.coolingCutoff || next.basis || next.signNode || next.receiptNode || next.deadlines?.length || next.dates?.length ? next : undefined);
  const setBasis = (basis: PolicyRule['basis']) => update((x) => { setPolicy(x, keepIf({ ...(x.policy ?? { basis: null }), basis })); });
  const setDates = (x: Scheme, fn: (d: Condition[]) => Condition[]) => { const next: PolicyRule = { ...(x.policy ?? { basis: null }) }; const d = fn(next.dates ?? []); if (d.length) next.dates = d; else delete next.dates; setPolicy(x, keepIf(next)); };

  const rows: Req[] = [
    ...policyDeadlines(p).flatMap((d): Req[] => { const node = scheme.basic.milestones.find((m) => m.id === d.nodeId); return node ? [{ key: `n-${d.dimensionId}`, dim: d.dimensionId, mode: milestoneKind(node) === 'monthly' ? 'monthly' : 'before', node }] : []; }),
    ...(p.dates ?? []).map((c): Req => ({ key: `c-${c.id}`, dim: condDim(c), mode: condMode(c), cond: c })),
  ];
  const nodeDims = new Set(rows.filter((r) => r.node).map((r) => r.dim));

  const remove = (x: Scheme, r: Req) => { if (r.node) setDeadlineFor(x, r.dim, null); else if (r.cond) setDates(x, (d) => d.filter((c) => c.id !== r.cond!.id)); };
  /** 新增一条要求：截止类（滚动、固定日期前）每个日期一条，以节点保存；其余为条件 */
  const add = (x: Scheme, dim: string, mode: Mode, carry?: string | null) => {
    if (mode === 'monthly') setDeadlineFor(x, dim, { kind: 'monthly', monthOffset: 1, day: 5 });
    else if (mode === 'before') setDeadlineFor(x, dim, { kind: 'deadline', end: carry ?? null });
    else setDates(x, (d) => [...d, { id: `pd${Date.now().toString(36)}${seq++}`, field: { kind: 'dimension', dimensionId: dim }, op: mode === 'after' ? 'gte' : mode, value: mode === 'between' ? undefined : carry ?? undefined }]);
  };
  const carryOf = (r: Req) => (r.node ? (milestoneKind(r.node) === 'deadline' ? r.node.end : null) : typeof r.cond?.value === 'string' ? r.cond.value : null);
  const changeMode = (r: Req, mode: Mode) => update((x) => {
    // 已有“固定日期前”条件改为滚动截止等：先移除原行，再按新方式添加
    if (r.cond && mode !== 'monthly' && mode !== 'before') { setDates(x, (d) => d.map((c) => (c.id === r.cond!.id ? { ...c, op: mode === 'after' ? 'gte' : mode, value: mode === 'between' ? undefined : carryOf(r) ?? undefined } : c))); return; }
    remove(x, r); add(x, r.dim, mode, carryOf(r));
  });
  const changeDim = (r: Req, dim: string) => update((x) => { const mode = modesOf(dim).includes(r.mode) ? r.mode : modesOf(dim)[0]; remove(x, r); add(x, dim, mode, mode === r.mode ? carryOf(r) : null); });
  const setNode = (r: Req, v: DeadlineValue) => update((x) => setDeadlineFor(x, r.dim, v));
  const setCond = (r: Req, value: unknown) => update((x) => setDates(x, (d) => d.map((c) => (c.id === r.cond!.id ? { ...c, value } : c))));
  const day = (v?: unknown) => (typeof v === 'string' && v ? dayjs(v) : null);
  const fmt = (v: dayjs.Dayjs | null | undefined) => v?.format('YYYY-MM-DD') ?? null;

  /** 可添加的日期：截止类已登记的日期仍可再加区间类要求，但不再重复加截止 */
  const quick = [SIGN_DIM, RECEIPT_DIM].filter((id) => !nodeDims.has(id));
  const defaultMode = (id: string): Mode => { const ms = modesOf(id); return nodeDims.has(id) ? ms.find((m) => m !== 'monthly' && m !== 'before') ?? ms[0] : ms[0]; };

  return (
    <div className="fixed-form">
      <Row label="业绩归属日期" tip="保单按哪个日期判断是否落在统计期间内；指标口径中已指定归属日期的，以指标为准">
        <Select aria-label="业绩归属日期" style={{ width: 200 }} value={p.basis ?? 'none'} options={[{ value: 'none', label: '按指标定义' }, ...BASIS_OPTIONS]}
          onChange={(v: string) => setBasis(v === 'none' ? null : v as PolicyRule['basis'])} />
      </Row>
      <Row label="日期例外">
        <PolicyDateExceptions scheme={scheme} rule={p} options={BASIS_OPTIONS} onChange={fn => update(x => {
          const next = { ...(x.policy ?? {basis:null}) };
          fn(next); setPolicy(x, keepIf(next));
        })} />
      </Row>
      <Row label="日期要求" tip="除归属日期外，保单的其他日期须满足的要求：如客户签收、回单录入须在统计月次月某日前，承保日期须在某一区间内。不添加即不设">
        <div id="policy-dates" style={{ flex: 1, minWidth: 0 }}>
          {rows.map((r) => {
            const modes = modesOf(r.dim).filter((m) => m === r.mode || !((m === 'monthly' || m === 'before') && nodeDims.has(r.dim) && !r.node));
            const rule = r.node?.rule ?? { kind: 'monthly' as const, monthOffset: 1, day: 5 };
            return (
              <Flex key={r.key} gap={8} align="center" wrap className="policy-req" style={{ marginBottom: 8 }}>
                <Select aria-label="日期" style={{ width: 170 }} showSearch optionFilterProp="label" value={r.dim}
                  options={DATE_IDS.filter((id) => id === r.dim || !(r.node && nodeDims.has(id))).map((id) => ({ value: id, label: dimOf(id)?.name ?? id }))} onChange={(v: string) => changeDim(r, v)} />
                <Select aria-label="要求" style={{ width: 170 }} value={r.mode} options={modes.map((m) => ({ value: m, label: MODE_LABEL[m] }))} onChange={(v: Mode) => changeMode(r, v)} />
                {r.mode === 'monthly' && r.node && <Space size={4}><span>统计月</span>
                  <Select aria-label="截止月份" style={{ width: 104 }} value={rule.monthOffset} options={[0, 1, 2].map((n) => ({ value: n, label: n === 0 ? '当月' : n === 1 ? '次月' : '后第2个月' }))}
                    onChange={(n: number) => setNode(r, { kind: 'monthly', monthOffset: n, day: rule.day })} />
                  <InputNumber aria-label="截止日" style={{ width: 68 }} min={1} max={31} value={rule.day} onChange={(v) => setNode(r, { kind: 'monthly', monthOffset: rule.monthOffset, day: v ?? 1 })} /><span>日前</span></Space>}
                {r.mode === 'before' && <Space size={4}><DatePicker aria-label="截止日期" value={day(r.node ? r.node.end : r.cond?.value)} onChange={(v) => (r.node ? setNode(r, { kind: 'deadline', end: fmt(v) }) : setCond(r, fmt(v) ?? undefined))} /><span>前</span></Space>}
                {r.mode === 'after' && <Space size={4}><DatePicker aria-label="起始日期" value={day(r.cond?.value)} onChange={(v) => setCond(r, fmt(v) ?? undefined)} /><span>起</span></Space>}
                {r.mode === 'eq' && <DatePicker aria-label="指定日期" value={day(r.cond?.value)} onChange={(v) => setCond(r, fmt(v) ?? undefined)} />}
                {r.mode === 'between' && <DatePicker.RangePicker aria-label="日期区间" allowEmpty={[true, true]} value={[day((r.cond?.value as unknown[] | undefined)?.[0]), day((r.cond?.value as unknown[] | undefined)?.[1])]}
                  onChange={(v) => setCond(r, v && (v[0] || v[1]) ? [fmt(v[0]), fmt(v[1])] : undefined)} />}
                {!locked && <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={`删除日期要求${dimOf(r.dim)?.name ?? ''}`} onClick={() => update((x) => remove(x, r))} />}
              </Flex>
            );
          })}
          {!rows.length && locked && <Typography.Text type="secondary">无</Typography.Text>}
          {!locked && <Flex gap={6} wrap align="center" className="quick-add">
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>{rows.length ? '继续添加：' : '添加：'}</Typography.Text>
            {quick.map((id) => <Button key={id} size="small" type="dashed" icon={<PlusOutlined />} onClick={() => update((x) => setDeadlineFor(x, id, { kind: 'monthly', monthOffset: 1, day: id === SIGN_DIM ? 5 : 19 }))}>{deadlineSubject(id)}截止</Button>)}
            <Select aria-label="其他日期" size="small" showSearch optionFilterProp="label" style={{ width: 150 }} popupMatchSelectWidth={false} placeholder="其他日期…" value={null}
              options={DATE_IDS.filter((id) => !quick.includes(id)).map((id) => ({ value: id, label: dimOf(id)?.name ?? id }))}
              onChange={(id: string | null) => { if (id) update((x) => add(x, id, defaultMode(id))); }} />
          </Flex>}
        </div>
      </Row>
      <div className="fixed-foot">
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          全方案统一，对全部业绩类指标生效{perf ? `（当前 ${perf} 项）` : ''}。可选日期与指标库的日期字段一致，随指标库更新。
        </Typography.Text>
      </div>
    </div>
  );
}
