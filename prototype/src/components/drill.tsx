/** 下钻汇总表：按给定的维度层级逐层聚合，点击行进入下一层，末层进入方案档案；执行监控、投产分析共用 */
import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Breadcrumb, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { RightOutlined } from '@ant-design/icons';
import { SchemeStatusTag } from '@/components/common';
import { DIM_NAME, dimKey, fmtRate, fmtRoi, fmtWan, fmtYuan, rollup, total, type Agg, type Dim, type Fact } from '@/utils/analysis';

const num: React.CSSProperties = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const N = ({ children, strong }: { children: ReactNode; strong?: boolean }) => <span style={{ ...num, fontWeight: strong ? 600 : undefined }}>{children}</span>;

export type DrillPath = { dim: Dim; key: string; label: string }[];
export interface DrillProps {
  facts: Fact[];
  /** 自上而下的维度层级，末层应为 scheme */
  levels: Dim[];
  /** 顶层名称，如“全辖”“湖北分公司” */
  rootLabel: string;
  /** exec = 执行监控口径（占用、应兑、兑现）；roi = 投产分析口径（预算、投入、执行率） */
  mode: 'exec' | 'roi';
  /** 进入方案档案时打开的页签 */
  archiveTab?: string;
  emptyText?: string;
  onScheme?: (id: string) => void;
  pathState?: [DrillPath, (path: DrillPath) => void];
}

export function DrillTable({ facts, levels, rootLabel, mode, archiveTab, onScheme, pathState, emptyText = '当前条件下没有方案' }: DrillProps) {
  const nav = useNavigate();
  const localPath = useState<DrillPath>([]);
  const [path, setPath] = pathState ?? localPath;
  const depth = Math.min(path.length, levels.length - 1);
  const cur = useMemo(() => path.slice(0, depth).reduce((fs, p) => fs.filter((f) => dimKey(f, p.dim) === p.key), facts), [facts, path, depth]);
  const dim = levels[depth];
  const rows = useMemo(() => rollup(cur, dim), [cur, dim]);
  const sum = useMemo(() => total(cur), [cur]);
  const leaf = dim === 'scheme';
  const hasMoney = cur.some((f) => f.money), hasHead = cur.some((f) => !f.money);
  const open = (a: Agg) => (leaf ? onScheme ? onScheme(a.key) : nav(`/archive/${a.key}${archiveTab ? `?tab=${archiveTab}` : ''}`) : setPath([...path.slice(0, depth), { dim, key: a.key, label: a.label }]));

  const cols: ColumnsType<Agg> = [
    { title: DIM_NAME[dim], render: (_v, a) => <a onClick={() => open(a)}>{a.label}{!leaf && <RightOutlined style={{ fontSize: 10, marginLeft: 6 }} />}</a> },
    ...(leaf ? [{ title: '状态', width: 90, render: (_v: unknown, a: Agg) => <SchemeStatusTag status={a.facts[0].status} /> }] : [{ title: '子方案（个）', width: 100, align: 'right' as const, render: (_v: unknown, a: Agg) => <N>{a.schemes}</N> }]),
    ...(mode === 'exec' ? [
      { title: '预算占用（万元）', width: 130, align: 'right' as const, render: (_v: unknown, a: Agg) => <N>{fmtWan(a.occupied)}</N> },
      { title: '累计应兑（万元）', width: 130, align: 'right' as const, render: (_v: unknown, a: Agg) => <N>{fmtWan(a.due)}</N> },
      { title: '应兑占预算占用', width: 120, align: 'right' as const, render: (_v: unknown, a: Agg) => <N>{fmtRate(a.due, a.occupied)}</N> },
      { title: '已兑现净额（万元）', width: 140, align: 'right' as const, render: (_v: unknown, a: Agg) => <N>{fmtWan(a.settled)}</N> },
    ] : [
      { title: '立项预算（万元）', width: 130, align: 'right' as const, render: (_v: unknown, a: Agg) => <N>{fmtWan(a.estimate)}</N> },
    ]),
    { title: '实际投入（万元）', width: 130, align: 'right', render: (_v, a) => <N>{fmtWan(a.input)}</N> },
    ...(mode === 'roi' ? [{ title: '预算执行率', width: 100, align: 'right' as const, render: (_v: unknown, a: Agg) => <N>{fmtRate(a.input, a.estimate)}</N> }] : []),
    ...(hasMoney ? [
      { title: '保费产出（万元）', width: 140, align: 'right' as const, render: (_v: unknown, a: Agg) => <N>{a.inputMoney > 0 || a.outputMoney > 0 ? fmtWan(a.outputMoney) : '—'}</N> },
      { title: '投产比', width: 90, align: 'right' as const, render: (_v: unknown, a: Agg) => <N strong>{fmtRoi(a.roi)}</N> },
    ] : []),
    ...(hasHead ? [
      { title: '人数类产出（人）', width: 130, align: 'right' as const, render: (_v: unknown, a: Agg) => <N>{a.outputHead > 0 ? a.outputHead.toLocaleString('zh-CN') : '—'}</N> },
      { title: '单位投入（元/人）', width: 140, align: 'right' as const, render: (_v: unknown, a: Agg) => <N strong>{fmtYuan(a.unitCost)}</N> },
    ] : []),
  ];
  // 合计行与列一一对应
  const sumCells: ReactNode[] = [
    <b key="l">合计</b>, leaf ? '' : <N strong>{sum.schemes}</N>,
    ...(mode === 'exec' ? [<N strong>{fmtWan(sum.occupied)}</N>, <N strong>{fmtWan(sum.due)}</N>, <N strong>{fmtRate(sum.due, sum.occupied)}</N>, <N strong>{fmtWan(sum.settled)}</N>] : [<N strong>{fmtWan(sum.estimate)}</N>]),
    <N strong>{fmtWan(sum.input)}</N>,
    ...(mode === 'roi' ? [<N strong>{fmtRate(sum.input, sum.estimate)}</N>] : []),
    ...(hasMoney ? [<N strong>{sum.inputMoney > 0 || sum.outputMoney > 0 ? fmtWan(sum.outputMoney) : '—'}</N>, <N strong>{fmtRoi(sum.roi)}</N>] : []),
    ...(hasHead ? [<N strong>{sum.outputHead > 0 ? sum.outputHead.toLocaleString('zh-CN') : '—'}</N>, <N strong>{fmtYuan(sum.unitCost)}</N>] : []),
  ];

  return (
    <div>
      <Breadcrumb style={{ marginBottom: 8 }} items={[
        { title: depth ? <a onClick={() => setPath([])}>{rootLabel}</a> : <b>{rootLabel}</b> },
        ...path.slice(0, depth).map((p, i) => ({ title: i < depth - 1 ? <a onClick={() => setPath(path.slice(0, i + 1))}>{p.label}</a> : <b>{p.label}</b> })),
      ]} />
      <Table<Agg> size="middle" rowKey="key" dataSource={rows} columns={cols} scroll={{ x: 'max-content' }} pagination={{ pageSize: 15, hideOnSinglePage: true }} locale={{ emptyText }}
        onRow={(a) => ({ onDoubleClick: () => open(a) })}
        summary={() => (rows.length > 0 ? <Table.Summary.Row style={{ background: '#fafafa' }}>{sumCells.map((c, i) => <Table.Summary.Cell key={i} index={i} align={i ? 'right' : undefined}>{c}</Table.Summary.Cell>)}</Table.Summary.Row> : null)} />
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        点击名称逐层查看：{levels.map((d) => DIM_NAME[d]).join(' → ')} → 方案档案。{hasHead && '人数类产出的方案不计算投产比，以单位投入（元/人）衡量。'}
      </Typography.Text>
    </div>
  );
}
