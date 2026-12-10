/** 全生命周期公共组件：单据状态、审批轨迹、生命周期进度、预算构成条、趋势图、指标卡 */
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, Flex, Steps, Tag, Timeline, Tooltip, Typography } from 'antd';
import type { Doc, Step } from '@/types/lifecycle';
import type { Scheme } from '@/types/scheme';
import { DOC_NAME, DOC_STATUS, ROLE_NAME, pct, yuan, type Balance } from '@/utils/lc';
import { userOf } from '@/mock/users';
import { orgName } from '@/mock/library';

export const DocStatusTag = ({ status }: { status: Doc['status'] }) => <Tag color={DOC_STATUS[status].color} style={{ marginInlineEnd: 0 }}>{DOC_STATUS[status].text}</Tag>;
export const DocTypeTag = ({ type }: { type: Doc['type'] }) => <Tag variant="filled" style={{ marginInlineEnd: 0 }}>{DOC_NAME[type]}</Tag>;

export const Money = ({ v, strong, color }: { v: number | null | undefined; strong?: boolean; color?: string }) => <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: strong ? 600 : undefined, color, whiteSpace: 'nowrap' }}>{yuan(v)}</span>;

export function Kpi({ label, value, unit, hint, color, onClick }: { label: string; value: ReactNode; unit?: string; hint?: ReactNode; color?: string; onClick?: () => void }) {
  return (
    <Card size="small" className="kpi" hoverable={!!onClick} onClick={onClick}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value" style={{ color }}>{value}{unit && <span className="kpi-unit">{unit}</span>}</div>
      {hint && <div className="kpi-hint">{hint}</div>}
    </Card>
  );
}

/** 审批轨迹：退回、撤回后重新提交的单据按报送次数分段展示，历次轨迹完整保留 */
export function FlowTrack({ doc }: { doc: Doc }) {
  const color = (s: Step) => ({ wait: 'gray', current: 'blue', approved: 'green', rejected: 'red' })[s.status];
  const text = (s: Step) => ({ wait: '待办理', current: '办理中', approved: '通过', rejected: '退回' })[s.status];
  const u0 = userOf(doc.createdBy);
  const stepItem = (s: Step) => {
    const u = userOf(s.userId);
    return { color: color(s), content: <div><b>{s.name}</b>　<Tag color={color(s) === 'gray' ? 'default' : color(s)} style={{ marginInlineEnd: 4 }}>{text(s)}</Tag>{u ? `${u.name}（${orgName(s.orgId)} · ${ROLE_NAME[s.role]}）` : ROLE_NAME[s.role]}{(s.time || s.comment) && <div className="muted">{s.time}{s.comment ? `　${s.comment}` : ''}</div>}</div> };
  };
  const start = (at?: string, note?: string, round?: number) => ({ color: 'green', content: <div><b>{round && round > 1 ? `重新提交（第 ${round} 次报送）` : '发起'}</b>　{u0?.name}（{u0?.dept}）<div className="muted">{at}{note ? `　${note}` : ''}</div></div> });
  const history = doc.history ?? [];
  // 重新编辑中、已作废的单据，其轨迹已全部归入历次报送
  const live = doc.steps.length > 0;
  return (
    <Timeline style={{ marginTop: 8 }} items={[
      ...history.flatMap((h) => [
        start(h.submittedAt, h.note, h.round),
        ...h.steps.filter((s) => s.status !== 'wait').map(stepItem),
        ...(h.outcome === '撤回' ? [{ color: 'gray', content: <div><b>发起人撤回</b><div className="muted">{h.endedAt}</div></div> }] : []),
      ]),
      ...(live || !history.length ? [start(doc.submittedAt ?? doc.createdAt, doc.note, live ? doc.round : undefined), ...doc.steps.map(stepItem)] : []),
      ...(doc.status === 'approved' ? [{ color: 'green', content: <div><b>审批完成</b><div className="muted">{doc.finishedAt}</div></div> }] : []),
      ...(doc.status === 'withdrawn' && live ? [{ color: 'gray', content: <div><b>发起人撤回</b><div className="muted">{doc.finishedAt}</div></div> }] : []),
      ...(doc.status === 'voided' ? [{ color: 'gray', content: <div><b>单据作废</b><div className="muted">{doc.finishedAt}</div></div> }] : []),
      ...(doc.status === 'draft' && history.length ? [{ color: 'blue', content: <div><b>修改中，待重新提交</b></div> }] : []),
    ]} />
  );
}

const STAGES: { key: string; title: string; of: Scheme['status'][] }[] = [
  { key: 'config', title: '方案配置', of: ['draft'] },
  { key: 'approve', title: '立项审批', of: ['reviewing'] },
  { key: 'run', title: '发布执行', of: ['approved', 'running'] },
  { key: 'settle', title: '兑现', of: ['settling'] },
  { key: 'eval', title: '评价', of: ['settled'] },
  { key: 'done', title: '归档', of: ['evaluated'] },
];
/** 方案生命周期进度 */
export function LifeSteps({ status, size = 'small' }: { status: Scheme['status']; size?: 'small' | 'default' }) {
  if (status === 'terminated') return <Steps size={size} current={2} status="error" items={[{ title: '方案配置' }, { title: '立项审批' }, { title: '已终止' }]} />;
  const cur = Math.max(0, STAGES.findIndex((s) => s.of.includes(status)));
  return <Steps size={size} current={status === 'evaluated' ? STAGES.length : cur} items={STAGES.map((s) => ({ title: s.title }))} />;
}

/** 预算构成条：已兑现 / 已预提 / 已占用未兑 / 预占 / 可用 */
export function BudgetBar({ b, height = 10 }: { b: Balance; height?: number }) {
  const total = Math.max(b.total, b.occupied + b.reserved, 1);
  const seg = [
    { k: '已兑现', v: b.settled, c: '#3f6ad8' }, { k: '已预提未兑', v: Math.max(0, b.accrued), c: '#7aa2f7' }, { k: '已占用未兑', v: Math.max(0, b.occupied - b.settled - Math.max(0, b.accrued)), c: '#bcd0ff' },
    { k: '预占（审批中）', v: b.reserved, c: '#f5b942' }, { k: '可用余额', v: Math.max(0, b.available), c: '#e8ebf0' },
  ];
  return (
    <div className="bbar" style={{ height }}>
      {seg.filter((s) => s.v > 0).map((s) => <Tooltip key={s.k} title={`${s.k} ${yuan(s.v)} 元（${pct(s.v / total)}）`}><div style={{ width: `${(s.v / total) * 100}%`, background: s.c }} /></Tooltip>)}
    </div>
  );
}
export const BudgetLegend = () => (
  <Flex gap={14} wrap style={{ fontSize: 12, color: '#6b7280' }}>
    {[['已兑现', '#3f6ad8'], ['已预提未兑', '#7aa2f7'], ['已占用未兑', '#bcd0ff'], ['预占（审批中）', '#f5b942'], ['可用余额', '#e8ebf0']].map(([k, c]) => <span key={k}><i style={{ display: 'inline-block', width: 10, height: 10, background: c, borderRadius: 2, marginRight: 4 }} />{k}</span>)}
  </Flex>
);

/** 进度对比条：实际进度与时间进度 */
export function RateBar({ value, mark, color = '#1d4ed8' }: { value: number; mark?: number; color?: string }) {
  return (
    <div className="rbar">
      <div style={{ width: `${Math.min(100, value * 100)}%`, background: color }} />
      {mark != null && <Tooltip title={`时间进度 ${pct(mark)}`}><i style={{ left: `${Math.min(100, mark * 100)}%` }} /></Tooltip>}
    </div>
  );
}

/** 趋势折线图（0～max 比例值） */
export function TrendChart({ series, lines, height = 180 }: { series: Record<string, number | string>[]; lines: { key: string; name: string; color: string; dash?: boolean }[]; height?: number }) {
  if (!series.length) return <Typography.Text type="secondary">方案尚未开始，暂无执行数据</Typography.Text>;
  const W = 640, H = height, L = 40, B = 24, T = 10, R = 10;
  const max = Math.max(1, ...series.flatMap((p) => lines.map((l) => Number(p[l.key])))) * 1.05;
  const x = (i: number) => L + ((W - L - R) * i) / Math.max(1, series.length - 1);
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height }} role="img" aria-label="执行趋势">
        {[0, 0.25, 0.5, 0.75, 1].filter((g) => g <= max).map((g) => <g key={g}><line x1={L} x2={W - R} y1={y(g)} y2={y(g)} stroke="#eef0f3" /><text x={L - 6} y={y(g) + 4} fontSize="11" textAnchor="end" fill="#9ca3af">{g * 100}%</text></g>)}
        {series.map((p, i) => (i % 2 === 1 || i === 0) && <text key={i} x={x(i)} y={H - 6} fontSize="11" textAnchor={i > 0 && i === series.length - 1 ? 'end' : 'middle'} fill="#9ca3af">{String(p.date).slice(5)}</text>)}
        {lines.map((l) => <polyline key={l.key} fill="none" stroke={l.color} strokeWidth="2" strokeDasharray={l.dash ? '5 4' : undefined} points={series.map((p, i) => `${x(i)},${y(Number(p[l.key]))}`).join(' ')} />)}
        {lines.filter((l) => !l.dash).map((l) => series.map((p, i) => <circle key={l.key + i} cx={x(i)} cy={y(Number(p[l.key]))} r="2.5" fill={l.color} />))}
      </svg>
      <Flex gap={16} justify="center" style={{ fontSize: 12, color: '#6b7280' }}>{lines.map((l) => <span key={l.key}><i style={{ display: 'inline-block', width: 14, height: 0, borderTop: `2px ${l.dash ? 'dashed' : 'solid'} ${l.color}`, verticalAlign: 'middle', marginRight: 4 }} />{l.name}</span>)}</Flex>
    </div>
  );
}

export function SchemeLink({ s, tab }: { s?: Scheme; tab?: string }) {
  const nav = useNavigate();
  if (!s) return <span>—</span>;
  return <a onClick={() => nav(`/archive/${s.id}${tab ? `?tab=${tab}` : ''}`)}>{s.basic.name}</a>;
}
export function DocLink({ doc }: { doc?: Doc }) {
  const nav = useNavigate();
  if (!doc) return <span>—</span>;
  return <a onClick={() => nav(`/docs/${doc.id}`)}>{doc.no}</a>;
}
export const Section = ({ title, extra, children, style }: { title: ReactNode; extra?: ReactNode; children: ReactNode; style?: React.CSSProperties }) => <Card size="small" title={title} extra={extra} style={{ marginBottom: 12, ...style }}>{children}</Card>;
