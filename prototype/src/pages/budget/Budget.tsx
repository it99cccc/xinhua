/** 预算池：额度由预算管理系统划拨，按机构 × 渠道 × 预算科目 × 年度管理；占用、预提、兑现、释放随单据自动记账 */
import { Fragment, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, Descriptions, Empty, Flex, Segmented, Select, Space, Table, Tabs, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useLC } from '@/store/lifecycle';
import { useStore } from '@/store';
import { PageHeader } from '@/components/common';
import { BudgetBar, BudgetLegend, DocLink, DocStatusTag, DocTypeTag, Kpi, SchemeLink, Section } from '@/components/lc';
import { AdjustModal, AllocateModal, useAdjustKinds, type AdjustKind } from '@/components/budget/BudgetActions';
import { ROLE_NAME, branchOf, childOrgs, orgLevel, pct, poolName, poolsFor } from '@/utils/lc';
import { fmtRate, fmtWan, fmtYuan, poolRows, scopeOrgOf, scopePools, sumPools, type PoolRow, type PoolSum, type ScopeMode } from '@/utils/analysis';
import { BUDGET_DIM_NAME, OVERDUE_DAYS, RELEASE_REASONS, entryBy, fundFlow, groupPools, overdueSchemes, poolAlerts, poolRecords, releaseRows, yearState, type BudgetDim, type ReleaseReason } from '@/utils/budgetView';
import { downloadCsv } from '@/utils/policyPayments';
import { isBusy } from '@/utils/engine';
import { pickTab } from '@/utils/form';
import { orgName } from '@/mock/library';
import { userOf } from '@/mock/users';
import type { Doc } from '@/types/lifecycle';

const TABS = ['overview', 'pool', 'usage', 'docs', 'release', 'sync'] as const;
const num: React.CSSProperties = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const Amt = ({ v, strong, color }: { v: number | null | undefined; strong?: boolean; color?: string }) => <span style={{ ...num, fontWeight: strong ? 600 : undefined, color }}>{fmtYuan(v)}</span>;
const branchLabel = (o: string) => (o === 'HQ' ? '总公司本级' : orgName(o));
const REASON_COLOR: Record<ReleaseReason, string> = { 正常兑现完毕: 'green', 零兑现: 'gold', 超期未兑现: 'orange', 明确不再兑现: 'red', 追回冲销: 'purple', 退回或撤回: 'default' };

/** 资金流向：六个环节依次列示，条形长度为占现有额度的比例 */
function FundFlow({ sum }: { sum: PoolSum }) {
  const stages = fundFlow(sum);
  const base = Math.max(sum.total, 1);
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'stretch', gap: 4, overflowX: 'auto' }}>
        {stages.map((s, i) => (
          <Fragment key={s.key}>
            {i > 0 && <div style={{ alignSelf: 'center', color: '#9ca3af', fontSize: 18, flex: '0 0 auto' }}>→</div>}
            <div style={{ flex: '1 1 0', minWidth: 138, border: '1px solid #e5e7eb', borderRadius: 8, padding: '10px 12px', background: '#fff' }}>
              <div style={{ fontSize: 12.5, color: '#6b7280' }}>{s.label}</div>
              <div style={{ ...num, fontSize: 18, fontWeight: 600, color: '#111827' }}>{fmtWan(s.amount)}<span style={{ fontSize: 12, fontWeight: 400, color: '#6b7280', marginLeft: 4 }}>万元</span></div>
              <div style={{ height: 6, background: '#eef0f3', borderRadius: 3, margin: '6px 0' }}><div style={{ height: '100%', borderRadius: 3, width: `${Math.min(100, (Math.max(0, s.amount) / base) * 100)}%`, background: s.color }} /></div>
              <div style={{ fontSize: 12, color: '#8a919c' }}>{i === 0 ? s.note : `占额度 ${fmtRate(s.amount, sum.total)}，${s.note}`}</div>
            </div>
          </Fragment>
        ))}
      </div>
      <div style={{ marginTop: 12, display: 'grid', gap: 4, fontSize: 13 }}>
        <div><span style={{ color: '#6b7280', display: 'inline-block', width: 76 }}>额度来源</span><span style={num}>系统划拨 {fmtWan(sum.q.assigned)} + 上级下拨 {fmtWan(sum.q.fromParent)} − 下拨下级 {fmtWan(sum.q.toChildren)}{sum.q.transfer ? ` ${sum.q.transfer > 0 ? '+' : '−'} 调剂 ${fmtWan(Math.abs(sum.q.transfer))}` : ''} = {fmtWan(sum.total)} 万元</span></div>
        <div><span style={{ color: '#6b7280', display: 'inline-block', width: 76 }}>占用去向</span><span style={num}>已兑现 {fmtWan(sum.settled)} + 预提余额 {fmtWan(sum.accrued)} + 尚未预提 {fmtWan(sum.occupied - sum.settled - sum.accrued)} = {fmtWan(sum.occupied)} 万元</span></div>
        <div><span style={{ color: '#6b7280', display: 'inline-block', width: 76 }}>可用余额</span><span style={num}>额度 {fmtWan(sum.total)} − 预占 {fmtWan(sum.reserved)} − 占用 {fmtWan(sum.occupied)} = <b>{fmtWan(sum.available)}</b> 万元</span></div>
      </div>
      <div style={{ marginTop: 10 }}><BudgetBar b={sum} height={14} /><div style={{ marginTop: 8 }}><BudgetLegend /></div></div>
    </>
  );
}

export default function Budget() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { lc, user, today, visible, can } = useLC();
  const { schemes } = useStore();
  const kinds = useAdjustKinds();
  const mine = useMemo(() => poolsFor(lc, user), [lc, user]);
  const years = [...new Set(mine.map((p) => p.year))].sort((a, b) => b - a);
  // 从工作台、预警跳转时可带 ?year= 直接定位到对应年度
  const requestedYear = Number(sp.get('year'));
  const currentYear = Number(today.slice(0, 4));
  const year = years.includes(requestedYear) ? requestedYear : years.includes(currentYear) ? currentYear : years[0] ?? currentYear;
  const [org, setOrg] = useState<string>();
  const isSub = orgLevel(user.orgId) === '中支';
  const [mode, setMode] = useState<ScopeMode>(isSub ? 'self' : 'all');
  const [view, setView] = useState<'balance' | 'quota'>('balance');
  const [dim, setDim] = useState<BudgetDim>('org');
  const [fChannel, setFChannel] = useState<string>();
  const [fSubject, setFSubject] = useState<string>();
  const [fReason, setFReason] = useState<ReleaseReason>();
  const [adj, setAdj] = useState<AdjustKind | null>(null);
  const [alloc, setAlloc] = useState(false);
  const tab = pickTab(sp.get('tab'), TABS);
  const go = (k: string, nextYear = year) => setSp({ year: String(nextYear), ...(k === 'overview' ? {} : { tab: k }) }, { replace: true });
  const scopeOrg = scopeOrgOf(user);
  const low = lc.settings.alert.poolLow;
  const ys = yearState(year, today);

  const all = useMemo(() => poolRows(lc, mine.filter((p) => p.year === year)), [lc, mine, year]);
  // 指标卡与下方各页签取同一范围：选定机构时为该机构（分公司含下辖）；否则按本级 / 全辖口径
  const shown = org ? all.filter((x) => branchOf(x.p.orgId) === org) : scopePools(all, scopeOrg, mode);
  const sum = sumPools(shown);
  const self = sumPools(scopePools(all, scopeOrg, 'self'));
  const ids = useMemo(() => new Set(shown.map((x) => x.p.id)), [shown]);
  const scopeText = org ? branchLabel(org) : mode === 'all' ? `${orgName(scopeOrg)}全辖` : isSub ? `所属${orgName(scopeOrg)}` : `${orgName(scopeOrg)}本级`;
  const listed = shown.filter((x) => (!fChannel || x.p.channel === fChannel) && (!fSubject || x.p.subject === fSubject));
  const listedSum = sumPools(listed);
  const groups = groupPools(shown, dim);
  const alerts = useMemo(() => poolAlerts(lc, schemes, shown, low), [lc, schemes, shown, low]);
  const { docs, sync } = useMemo(() => poolRecords(lc, shown.map((x) => x.p), user), [lc, shown, user]);
  const busyDocs = docs.filter((d) => isBusy(d));
  const doneDocs = docs.filter((d) => !isBusy(d));
  const netOf = useMemo(() => { const m = new Map<string, number>(); lc.entries.forEach((e) => { if (e.schemeId && e.d.settled) m.set(e.schemeId, (m.get(e.schemeId) ?? 0) + e.d.settled); }); return m; }, [lc.entries]);
  const usage = visible.map((s) => ({ s, rt: lc.runtimes.find((r) => r.schemeId === s.id) })).filter((x): x is { s: typeof x.s; rt: NonNullable<typeof x.rt> } => !!x.rt && !!x.rt.poolId && ids.has(x.rt.poolId) && (x.rt.occupied > 0 || x.rt.reserved > 0 || x.rt.settled > 0 || x.rt.released > 0))
    .sort((a, b) => b.rt.occupied + b.rt.reserved - a.rt.occupied - a.rt.reserved);
  const releases = useMemo(() => releaseRows(lc, ids), [lc, ids]);
  const relShown = releases.filter((r) => !fReason || r.reason === fReason);
  const relBy = (r: ReleaseReason) => releases.filter((x) => x.reason === r).reduce((a, x) => a + x.amount, 0);
  const overdue = useMemo(() => overdueSchemes(lc, schemes, ids, today), [lc, schemes, ids, today]);
  const canAlloc = can('budget.manage') && lc.pools.some((p) => p.orgId === user.orgId) && childOrgs(user.orgId).length > 0;
  const sName = (id?: string) => schemes.find((s) => s.id === id)?.basic.name ?? '';

  const head: ColumnsType<PoolRow> = [
    { title: '机构｜渠道', width: 136, render: (_v, x) => `${orgName(x.p.orgId)}｜${x.p.channel}` },
    { title: '预算科目', render: (_v, x) => <a>{x.p.subject}</a> },
  ];
  const balanceCols: ColumnsType<PoolRow> = [
    ...head,
    { title: '现有额度', width: 116, align: 'right', render: (_v, x) => <Amt v={x.b.total} /> },
    { title: '预占', width: 104, align: 'right', render: (_v, x) => <Amt v={x.b.reserved} /> },
    { title: '已占用', width: 116, align: 'right', render: (_v, x) => <Amt v={x.b.occupied} /> },
    { title: '预提余额', width: 104, align: 'right', render: (_v, x) => <Amt v={x.b.accrued} /> },
    { title: '已兑现净额', width: 116, align: 'right', render: (_v, x) => <Amt v={x.b.settled} /> },
    { title: ys === 'closed' ? '年末作废' : '可用余额', width: 118, align: 'right', render: (_v, x) => <div><Amt v={x.b.available} strong color={ys !== 'closed' && x.b.total && x.b.available / x.b.total < low ? '#dc2626' : undefined} />{ys !== 'closed' && x.b.total > 0 && x.b.available / x.b.total < low && <div><Tag color="red" style={{ marginInlineEnd: 0 }}>余额预警</Tag></div>}</div> },
    { title: '占用率 / 执行率', width: 122, align: 'right', render: (_v, x) => <span style={num}>{fmtRate(x.b.occupied + x.b.reserved, x.b.total)} / {fmtRate(x.b.settled, x.b.total)}</span> },
    { title: '余额构成', width: 112, render: (_v, x) => <BudgetBar b={x.b} /> },
  ];
  const quotaCols: ColumnsType<PoolRow> = [
    ...head,
    { title: '系统划拨', width: 140, align: 'right', render: (_v, x) => <Amt v={x.q.assigned} /> },
    { title: '上级下拨', width: 140, align: 'right', render: (_v, x) => <Amt v={x.q.fromParent} /> },
    { title: '下拨下级', width: 140, align: 'right', render: (_v, x) => <Amt v={x.q.toChildren} /> },
    { title: '调剂净额', width: 140, align: 'right', render: (_v, x) => <Amt v={x.q.transfer} color={x.q.transfer < 0 ? '#dc2626' : undefined} /> },
    ...(listed.some((x) => x.q.other) ? [{ title: '其他变动', width: 140, align: 'right' as const, render: (_v: unknown, x: PoolRow) => <Amt v={x.q.other} /> }] : []),
    { title: '现有额度', width: 140, align: 'right', render: (_v, x) => <Amt v={x.b.total} strong /> },
  ];
  const sumRow = (s: PoolSum, label: string) => (view === 'balance'
    ? [label, '', <Amt v={s.total} strong />, <Amt v={s.reserved} strong />, <Amt v={s.occupied} strong />, <Amt v={s.accrued} strong />, <Amt v={s.settled} strong />, <Amt v={s.available} strong />, <b style={num}>{fmtRate(s.occupied + s.reserved, s.total)} / {fmtRate(s.settled, s.total)}</b>, '']
    : [label, '', <Amt v={s.q.assigned} strong />, <Amt v={s.q.fromParent} strong />, <Amt v={s.q.toChildren} strong />, <Amt v={s.q.transfer} strong />, ...(listed.some((x) => x.q.other) ? [<Amt v={s.q.other} strong />] : []), <Amt v={s.total} strong />]);
  type ExecRow = { key: string; label: string; sum: PoolSum; poolId?: string; rows?: PoolRow[] };
  const execCols = (name: string, nested = false): ColumnsType<ExecRow> => [
    { title: name, render: (_v, g) => (nested ? <a>{g.label}</a> : <span><b>{g.label}</b><span className="muted">　{g.sum.pools} 个预算池</span></span>) },
    { title: '现有额度', width: 116, align: 'right', render: (_v, g) => <Amt v={g.sum.total} /> },
    { title: '预占', width: 104, align: 'right', render: (_v, g) => <Amt v={g.sum.reserved} /> },
    { title: '已占用', width: 116, align: 'right', render: (_v, g) => <Amt v={g.sum.occupied} /> },
    { title: '预提余额', width: 104, align: 'right', render: (_v, g) => <Amt v={g.sum.accrued} /> },
    { title: '已兑现净额', width: 116, align: 'right', render: (_v, g) => <Amt v={g.sum.settled} /> },
    { title: ys === 'closed' ? '年末作废' : '可用余额', width: 116, align: 'right', render: (_v, g) => <Amt v={g.sum.available} strong /> },
    { title: '占用率 / 执行率', width: 122, align: 'right', render: (_v, g) => <span style={num}>{fmtRate(g.sum.occupied + g.sum.reserved, g.sum.total)} / {fmtRate(g.sum.settled, g.sum.total)}</span> },
    { title: '余额构成', width: 112, render: (_v, g) => <BudgetBar b={g.sum} /> },
  ];
  const docCols: ColumnsType<Doc> = [
    { title: '单据编号', width: 150, render: (_v, d) => <DocLink doc={d} /> },
    { title: '类型', width: 130, render: (_v, d) => <Space size={4}><DocTypeTag type={d.type} />{d.payload.adjustKind && <Tag style={{ marginInlineEnd: 0 }}>{d.payload.adjustKind}</Tag>}</Space> },
    { title: '事项', render: (_v, d) => d.title },
    { title: '关联方案', width: 240, render: (_v, d) => (d.schemeIds[0] ? <SchemeLink s={schemes.find((s) => s.id === d.schemeIds[0])} tab="budget" /> : '—') },
    { title: '整单金额（元）', width: 140, align: 'right', render: (_v, d) => <Amt v={d.amount} /> },
    { title: '发起', width: 190, render: (_v, d) => `${userOf(d.createdBy)?.name ?? ''}　${(d.submittedAt ?? d.createdAt).slice(0, 16)}` },
    { title: '当前环节', width: 170, render: (_v, d) => { const c = d.steps.find((s) => s.status === 'current'); return c ? `${c.name}（${userOf(c.userId ?? '')?.name ?? ''}）` : '—'; } },
    { title: '状态', width: 90, render: (_v, d) => <DocStatusTag status={d.status} /> },
  ];
  const flowText = (type: 'adjust' | 'allocate') => lc.settings.flows[type].map((n) => `${n.name}${n.cond ? (n.cond.kind === 'amountGte' ? `（金额达到 ${fmtWan(n.cond.value)} 万元）` : n.cond.kind === 'crossSubject' ? '（跨科目或跨渠道调剂）' : '（中支发起）') : ''}`).join(' → ');

  const exportPools = () => downloadCsv(`预算池_${year}年度_${scopeText}.csv`, [
    ['机构', '渠道', '预算科目', '年度', '系统划拨', '上级下拨', '下拨下级', '调剂净额', '现有额度', '预占', '已占用', '预提余额', '已兑现净额', '累计释放', '可用余额'],
    ...listed.map((x) => [orgName(x.p.orgId), x.p.channel, x.p.subject, x.p.year, x.q.assigned, x.q.fromParent, x.q.toChildren, x.q.transfer, x.b.total, x.b.reserved, x.b.occupied, x.b.accrued, x.b.settled, x.b.released, x.b.available]),
  ]);
  const exportUsage = () => downloadCsv(`方案占用_${year}年度_${scopeText}.csv`, [
    ['子方案', '机构', '渠道', '预算科目', '现行预算', '预占', '预算占用', '预提余额', '已兑现净额', '已释放'],
    ...usage.map((x) => [x.s.basic.name, orgName(x.s.basic.orgId), x.s.basic.channel, lc.pools.find((p) => p.id === x.rt.poolId)?.subject ?? '', x.rt.estimate ?? 0, x.rt.reserved, x.rt.occupied, x.rt.accrued, netOf.get(x.s.id) ?? 0, x.rt.released]),
  ]);
  const exportRelease = () => downloadCsv(`预算释放记录_${year}年度_${scopeText}.csv`, [
    ['时间', '释放类型', '释放原因', '机构', '渠道', '预算科目', '子方案', '释放金额', '关联单据', '说明', '经办'],
    ...relShown.map((r) => [r.e.time, r.kind, r.reason, orgName(r.pool.orgId), r.pool.channel, r.pool.subject, sName(r.e.schemeId), r.amount, lc.docs.find((d) => d.id === r.e.docId)?.no ?? '', r.e.note ?? '', entryBy(r.e)]),
  ]);

  const overview = (
    <>
      <Section title="资金流向" extra={<span className="muted">{year}年度｜{scopeText}</span>}><FundFlow sum={sum} /></Section>
      {ys !== 'closed' && <Section title={`余额预警（${alerts.length}）`} extra={<span className="muted">可用余额低于现有额度的 {pct(low, 0)} 时预警</span>}>
        {alerts.length === 0 ? <Typography.Text type="secondary">当前范围内各预算池可用余额均高于预警线。</Typography.Text> : alerts.map((a) => (
          <Alert key={a.row.p.id} type="warning" showIcon style={{ marginBottom: 8 }}
            title={<Space size={8} wrap><a onClick={() => nav(`/budget/pools/${a.row.p.id}`)}>{poolName(a.row.p)}</a><span>可用余额 <b style={num}>{fmtYuan(a.row.b.available)}</b> 元，占现有额度 {pct(a.rate)}</span></Space>}
            description={<div style={{ fontSize: 13 }}>
              {a.inflight.length > 0 && <div>在审单据（已预占，审批通过后转为占用）：{a.inflight.map((d) => <span key={d.id} style={{ marginRight: 12 }}><DocLink doc={d} />　{d.title}　<span style={num}>{fmtYuan(d.amount)}</span> 元</span>)}</div>}
              {a.pending.length > 0 && <div>方案变更已批准、待办理预算追加：{a.pending.map((x) => <span key={x.s.id} style={{ marginRight: 12 }}><SchemeLink s={x.s} tab="budget" />　需追加 <span style={num}>{fmtYuan(x.need)}</span> 元{x.need > a.row.b.available && <Tag color="red" style={{ marginInlineStart: 6 }}>余额不足</Tag>}</span>)}</div>}
              {a.blocked.length > 0 && <div>尚未立项、方案预算超过可用余额（提交立项将被阻断）：{a.blocked.map((x) => <span key={x.s.id} style={{ marginRight: 12 }}><SchemeLink s={x.s} />　方案预算 <span style={num}>{fmtYuan(x.need)}</span> 元</span>)}</div>}
              {!a.inflight.length && !a.pending.length && !a.blocked.length && <div>暂无受影响的在审立项与待办调整。</div>}
              <div className="muted">余额不足时可由预算管理岗办理额度调剂，或向上级申请下拨。</div>
            </div>} />
        ))}
      </Section>}
      <Section title="执行分析" extra={<Segmented size="small" value={dim} onChange={(v) => setDim(v as BudgetDim)} options={(Object.keys(BUDGET_DIM_NAME) as BudgetDim[]).map((k) => ({ value: k, label: `按${BUDGET_DIM_NAME[k]}` }))} />}>
        <Table<ExecRow> size="small" rowKey="key" dataSource={groups} pagination={false} locale={{ emptyText: '当前范围内没有预算池' }}
          expandable={{ expandRowByClick: true, expandedRowRender: (g) => (
            <Table<ExecRow> size="small" rowKey="key" pagination={false} showHeader={false}
              dataSource={(g.rows ?? []).map((x) => ({ key: x.p.id, poolId: x.p.id, label: `${orgName(x.p.orgId)}｜${x.p.channel}｜${x.p.subject}`, sum: { ...x.b, pools: 1, q: x.q } }))}
              onRow={(x) => ({ onClick: () => nav(`/budget/pools/${x.poolId}`), style: { cursor: 'pointer' } })}
              columns={execCols('预算池', true)} />
          ) }}
          columns={execCols(BUDGET_DIM_NAME[dim])}
          summary={() => (groups.length > 1 ? <Table.Summary.Row style={{ background: '#fafafa' }}>{['', <span><b>合计</b><span className="muted">　{sum.pools} 个预算池</span></span>, <Amt v={sum.total} strong />, <Amt v={sum.reserved} strong />, <Amt v={sum.occupied} strong />, <Amt v={sum.accrued} strong />, <Amt v={sum.settled} strong />, <Amt v={sum.available} strong />, <b style={num}>{fmtRate(sum.occupied + sum.reserved, sum.total)} / {fmtRate(sum.settled, sum.total)}</b>, ''].map((c, i) => <Table.Summary.Cell key={i} index={i} align={i > 1 ? 'right' : undefined}>{c}</Table.Summary.Cell>)}</Table.Summary.Row> : null)} />
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>金额单位：元。展开一行查看该{BUDGET_DIM_NAME[dim]}下的预算池，点击预算池进入明细。占用率 =（预占 + 已占用）/ 现有额度；执行率 = 已兑现净额 / 现有额度。</Typography.Text>
      </Section>
    </>
  );

  return (
    <div className="page">
      <PageHeader title="预算池" desc="额度来源于预算管理系统划拨与上级下拨，本系统在已划拨额度内管控动支：立项提交即预占，审批通过转为占用，退回或撤回自动释放；余额不足时不得立项，无预算占用不得兑现。"
        extra={<>
          {kinds.length > 0 && <Button onClick={() => setAdj(kinds[0])}>发起预算调整</Button>}
          {canAlloc && <Button onClick={() => setAlloc(true)}>额度下拨</Button>}
        </>} />
      <Flex gap={12} style={{ marginBottom: 12 }} align="center" wrap>
        <Segmented value={year} onChange={(v) => go(tab, Number(v))} options={years.map((y) => ({ value: y, label: `${y}年度` }))} />
        {!isSub && <Segmented value={org ? '' : mode} disabled={!!org} onChange={(v) => setMode(v as ScopeMode)} options={[{ value: 'all', label: '全辖' }, { value: 'self', label: '本级' }]} />}
        <Select allowClear placeholder="全部机构" style={{ width: 180 }} value={org} onChange={setOrg} options={[...new Set(all.map((x) => branchOf(x.p.orgId)))].map((o) => ({ value: o, label: branchLabel(o) }))} />
        <Typography.Text type="secondary" style={{ fontSize: 13 }}>
          统计范围：{scopeText}，{sum.pools} 个预算池。{!org && mode === 'all' && '全辖额度为本级与下辖机构现有额度之和，已下拨下级的额度只在下级预算池中计算一次。'}{isSub && '中支使用所属分公司预算池，以下为所属分公司口径。'}
        </Typography.Text>
      </Flex>
      {ys === 'closed' && <Alert style={{ marginBottom: 12 }} type="info" showIcon title={`${year} 年度预算已关闭：未使用额度 ${fmtWan(sum.available)} 万元已于 ${year}-12-31 作废，不结转下一年度`} description="预算按业务所属年度占用。年度关闭后，已占用的方案仍在原年度额度内兑现；此后发生的结余、终止释放不回补下一年度额度。" />}
      {ys === 'current' && lc.settings.budget.yearEndVoid && <Alert style={{ marginBottom: 12 }} type="info" showIcon title={`${year} 年度预算将于 ${year}-12-31 关闭，届时未使用额度作废、不结转。当前可用余额 ${fmtWan(sum.available)} 万元${sum.reserved ? `，另有预占 ${fmtWan(sum.reserved)} 万元在审批中` : ''}`} />}
      {ys === 'advance' && <Alert style={{ marginBottom: 12 }} type="info" showIcon title={`${year} 年度预算已提前开放`} description={`方案按业务所属年度占用预算：方案期间止日在 ${year} 年的方案（如开门红）占用 ${year} 年度额度，立项时须填写提前占用的授权依据。`} />}
      <div className="kpi-grid">
        <Kpi label="预算额度" value={fmtWan(sum.total)} unit="万元" hint={!org && mode === 'all' && !isSub ? `本级 ${fmtWan(self.total)} 万元，下辖机构 ${fmtWan(sum.total - self.total)} 万元` : `已下拨下级 ${fmtWan(sum.q.toChildren)} 万元`} />
        <Kpi label="预占（审批中）" value={fmtWan(sum.reserved)} unit="万元" />
        <Kpi label="已占用" value={fmtWan(sum.occupied)} unit="万元" hint={`占额度 ${fmtRate(sum.occupied, sum.total)}`} />
        <Kpi label="预提余额" value={fmtWan(sum.accrued)} unit="万元" hint="已预提尚未兑现" />
        <Kpi label="已兑现净额" value={fmtWan(sum.settled)} unit="万元" hint={`执行率 ${fmtRate(sum.settled, sum.total)}（占额度）`} />
        <Kpi label={ys === 'closed' ? '年末作废额度' : '可用余额'} value={fmtWan(sum.available)} unit="万元" color={ys === 'closed' ? undefined : sum.total && sum.available / sum.total < low ? '#dc2626' : '#059669'} hint={`累计释放回池 ${fmtWan(sum.released)} 万元`} onClick={() => go('release')} />
      </div>
      <Tabs activeKey={tab} onChange={go} items={[
        { key: 'overview', label: '总览', children: overview },
        { key: 'pool', label: `预算池（${shown.length}）`, children: <>
          <Flex justify="space-between" align="center" style={{ marginBottom: 8 }} wrap gap={8}>
            <Space wrap>
              <Select allowClear placeholder="全部渠道" style={{ width: 130 }} value={fChannel} onChange={setFChannel} options={[...new Set(shown.map((x) => x.p.channel))].map((v) => ({ value: v, label: v }))} />
              <Select allowClear placeholder="全部预算科目" style={{ width: 240 }} value={fSubject} onChange={setFSubject} options={[...new Set(shown.map((x) => x.p.subject))].map((v) => ({ value: v, label: v }))} />
              <Segmented size="small" value={view} onChange={(v) => setView(v as 'balance' | 'quota')} options={[{ value: 'balance', label: '余额与执行' }, { value: 'quota', label: '额度构成' }]} />
            </Space>
            <Button size="small" onClick={exportPools} disabled={!listed.length}>导出</Button>
          </Flex>
          <Table size="middle" rowKey={(x) => x.p.id} dataSource={listed} pagination={false} locale={{ emptyText: '当前范围内没有预算池' }}
            onRow={(x) => ({ onClick: () => nav(`/budget/pools/${x.p.id}`), style: { cursor: 'pointer' } })}
            columns={view === 'balance' ? balanceCols : quotaCols}
            summary={() => (listed.length > 1 ? <Table.Summary.Row style={{ background: '#fafafa' }}>{sumRow(listedSum, '合计').map((c, i) => <Table.Summary.Cell key={i} index={i} align={i > 1 ? 'right' : undefined}>{i === 0 ? <b>{c}</b> : c}</Table.Summary.Cell>)}</Table.Summary.Row> : null)} />
          <div style={{ marginTop: 8 }}>{view === 'balance' ? <><BudgetLegend /><Typography.Text type="secondary" style={{ fontSize: 12 }}>　金额单位：元。</Typography.Text></> : <Typography.Text type="secondary" style={{ fontSize: 12 }}>金额单位：元。现有额度 = 系统划拨 + 上级下拨 − 下拨下级 + 调剂净额，由预算池流水汇总。</Typography.Text>}</div>
        </> },
        { key: 'usage', label: `方案占用（${usage.length}）`, children: <>
          <Flex justify="space-between" align="center" style={{ marginBottom: 8 }}><Typography.Text type="secondary" style={{ fontSize: 13 }}>预算池不细分到方案，但每笔占用都记录来源子方案；金额向主方案汇总。金额单位：元。</Typography.Text><Button size="small" onClick={exportUsage} disabled={!usage.length}>导出</Button></Flex>
          <Table size="middle" rowKey={(x) => x.s.id} dataSource={usage} pagination={{ pageSize: 12, hideOnSinglePage: true }} locale={{ emptyText: '本年度暂无方案占用预算' }}
            columns={[
              { title: '子方案', render: (_v, x) => <SchemeLink s={x.s} tab="budget" /> },
              { title: '预算科目', width: 140, render: (_v, x) => lc.pools.find((p) => p.id === x.rt.poolId)?.subject },
              { title: '现行预算', width: 116, align: 'right', render: (_v, x) => <Amt v={x.rt.estimate} /> },
              { title: '预占', width: 104, align: 'right', render: (_v, x) => <Amt v={x.rt.reserved} /> },
              { title: '预算占用', width: 116, align: 'right', render: (_v, x) => <Amt v={x.rt.occupied} /> },
              { title: '预提余额', width: 104, align: 'right', render: (_v, x) => <Amt v={x.rt.accrued} /> },
              { title: '已兑现净额', width: 116, align: 'right', render: (_v, x) => <Amt v={netOf.get(x.s.id) ?? 0} /> },
              { title: '已释放', width: 104, align: 'right', render: (_v, x) => <Amt v={x.rt.released} /> },
              { title: '执行率', width: 72, align: 'right', render: (_v, x) => <span style={num}>{fmtRate(netOf.get(x.s.id) ?? 0, x.rt.estimate ?? 0, 0)}</span> },
            ]} />
        </> },
        { key: 'docs', label: `调整与下拨（${docs.length}）`, children: <>
          <Section title="发起">
            <Flex gap={12} wrap>
              {([['追加', '执行中方案预算不足时，从预算池可用余额增加占用。提交即预占，通过后转占用。'], ['调减', '核减方案未兑现占用，额度回到预算池可用余额。'], ['调剂', '同机构、同年度预算池之间转移额度。']] as [AdjustKind, string][]).map(([k, t]) => (
                <div key={k} style={{ flex: '1 1 220px', border: '1px solid #e5e7eb', borderRadius: 8, padding: 12 }}>
                  <Flex justify="space-between" align="center"><b>预算{k}</b><Button size="small" type="link" disabled={!kinds.includes(k)} onClick={() => setAdj(k)}>发起</Button></Flex>
                  <div className="muted" style={{ fontSize: 12.5 }}>{t}</div>
                  <div className="muted" style={{ fontSize: 12 }}>发起岗位：{k === '调剂' ? ROLE_NAME.budget : ROLE_NAME.handler}</div>
                </div>
              ))}
              <div style={{ flex: '1 1 220px', border: '1px solid #e5e7eb', borderRadius: 8, padding: 12 }}>
                <Flex justify="space-between" align="center"><b>额度下拨</b><Button size="small" type="link" disabled={!canAlloc} onClick={() => setAlloc(true)}>发起</Button></Flex>
                <div className="muted" style={{ fontSize: 12.5 }}>上级机构向下级机构下拨额度，通过后转入下级同渠道、同科目、同年度预算池，并回写预算管理系统。</div>
                <div className="muted" style={{ fontSize: 12 }}>发起岗位：上级机构{ROLE_NAME.budget}</div>
              </div>
            </Flex>
          </Section>
          <Section title={`在办（${busyDocs.length}）`}><Table size="small" rowKey="id" dataSource={busyDocs} pagination={false} scroll={{ x: 'max-content' }} locale={{ emptyText: '没有在办的预算调整单与额度下拨单' }} columns={docCols} /></Section>
          <Section title={`已办结（${doneDocs.length}）`}><Table size="small" rowKey="id" dataSource={doneDocs} pagination={{ pageSize: 10, hideOnSinglePage: true }} scroll={{ x: 'max-content' }} locale={{ emptyText: '暂无已办结单据' }} columns={docCols.filter((c) => c.title !== '当前环节')} /></Section>
          <Section title="办理规则">
            <Descriptions size="small" column={1} items={[
              { key: '1', label: '预占与释放', children: '追加、调剂、下拨提交后即在转出预算池预占；审批通过后入账，退回或撤回自动释放预占。调减在审批通过时核减占用。' },
              { key: '2', label: '追加', children: '追加金额不得超过预算池可用余额；余额不足时先办理额度调剂或申请上级下拨。方案变更批准的变更后预算高于现行预算时，须另行办理追加后方可按新预算兑现。' },
              { key: '3', label: '调减', children: '调减金额不得超过未兑现占用（预算占用 − 已兑现 − 在办兑现）；调减后预提余额超出未兑现占用的部分即时冲回。' },
              { key: '4', label: '调剂', children: `限同机构、同年度；${lc.settings.budget.allowCrossSubject ? '允许跨预算科目，须上级预算管理岗复核' : '不允许跨预算科目'}；${lc.settings.budget.allowCrossChannel ? '允许跨渠道' : '不允许跨渠道'}。` },
              { key: '5', label: '同一方案', children: '同一子方案只允许一张在办预算调整单。' },
              { key: '6', label: '预算调整单审批', children: flowText('adjust') },
              { key: '7', label: '额度下拨单审批', children: flowText('allocate') },
              { key: '8', label: '回写', children: '预算调整、额度下拨审批通过后，结果回写预算管理系统，记录见“划拨与回写”。' },
            ]} />
          </Section>
        </> },
        { key: 'release', label: `释放记录（${releases.length}）`, children: <>
          <div className="kpi-grid">
            {RELEASE_REASONS.map((r) => <Kpi key={r} label={r === '退回或撤回' ? '退回或撤回（预占释放）' : r} value={fmtWan(relBy(r))} unit="万元" hint={`${releases.filter((x) => x.reason === r).length} 笔`} onClick={() => setFReason(fReason === r ? undefined : r)} color={fReason === r ? '#1d4ed8' : undefined} />)}
          </div>
          <Flex justify="space-between" align="center" style={{ marginBottom: 8 }} wrap gap={8}>
            <Space wrap>
              <Select allowClear placeholder="全部释放原因" style={{ width: 200 }} value={fReason} onChange={setFReason} options={RELEASE_REASONS.map((r) => ({ value: r, label: r }))} />
              <Typography.Text type="secondary" style={{ fontSize: 13 }}>占用释放后额度回到预算池可用余额；累计占用释放 {fmtWan(sum.released)} 万元。</Typography.Text>
            </Space>
            <Button size="small" onClick={exportRelease} disabled={!relShown.length}>导出</Button>
          </Flex>
          <Table size="middle" rowKey={(r) => r.e.id} dataSource={relShown} pagination={{ pageSize: 12, hideOnSinglePage: true }} scroll={{ x: 'max-content' }} locale={{ emptyText: '当前范围内没有释放记录' }}
            columns={[
              { title: '时间', width: 150, render: (_v, r) => r.e.time },
              { title: '释放原因', width: 150, render: (_v, r) => <Tag color={REASON_COLOR[r.reason]} style={{ marginInlineEnd: 0 }}>{r.reason}</Tag> },
              { title: '类型', width: 90, render: (_v, r) => r.kind },
              { title: '预算池', width: 300, render: (_v, r) => <a onClick={() => nav(`/budget/pools/${r.pool.id}`)}>{orgName(r.pool.orgId)}｜{r.pool.channel}｜{r.pool.subject}</a> },
              { title: '子方案', render: (_v, r) => (r.e.schemeId ? <SchemeLink s={schemes.find((s) => s.id === r.e.schemeId)} tab="budget" /> : '—') },
              { title: '释放金额（元）', width: 150, align: 'right', render: (_v, r) => <Amt v={r.amount} strong /> },
              { title: '关联单据', width: 150, render: (_v, r) => <DocLink doc={lc.docs.find((d) => d.id === r.e.docId)} /> },
              { title: '说明', width: 180, render: (_v, r) => r.e.note ?? '' },
              { title: '经办', width: 200, render: (_v, r) => entryBy(r.e) },
            ]} />
          <Section title={`超期未兑现待处理（${overdue.length}）`} style={{ marginTop: 12 }} extra={<span className="muted">方案期间结束超过 {OVERDUE_DAYS} 天仍有未兑现占用</span>}>
            {overdue.length === 0 ? <Typography.Text type="secondary">当前没有超期未兑现的方案。</Typography.Text> : (
              <Table size="small" rowKey={(x) => x.s.id} dataSource={overdue} pagination={false}
                columns={[
                  { title: '子方案', render: (_v, x) => <SchemeLink s={x.s} tab="settle" /> },
                  { title: '方案期间止日', width: 130, render: (_v, x) => x.end },
                  { title: '已超期（天）', width: 110, align: 'right', render: (_v, x) => x.days },
                  { title: '未兑现占用（元）', width: 160, align: 'right', render: (_v, x) => <Amt v={x.remain} strong /> },
                  { title: '处理', width: 220, render: (_v, x) => <Space size={12}><a onClick={() => nav(`/archive/${x.s.id}?tab=settle`)}>办理兑现</a><a onClick={() => nav(`/archive/${x.s.id}?tab=budget`)}>办理终止或调减</a></Space> },
                ]} />
            )}
          </Section>
        </> },
        { key: 'sync', label: `划拨与回写（${sync.length}）`, children: <>
          <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>{year} 年度 · {scopeText}。按关联预算池归属年度列示，跨池单据显示整笔接口金额。</Typography.Paragraph>
          {sync.length === 0 ? <Empty description="暂无划拨与回写记录" /> : (
            <Table size="middle" rowKey="id" dataSource={sync} pagination={{ pageSize: 12, hideOnSinglePage: true }} scroll={{ x: 'max-content' }}
              columns={[
                { title: '时间', width: 150, dataIndex: 'time' },
                { title: '方向', width: 80, render: (_v, i) => <Tag color={i.direction === '接收' ? 'blue' : 'default'} style={{ marginInlineEnd: 0 }}>{i.direction}</Tag> },
                { title: '业务', width: 130, dataIndex: 'biz' },
                { title: '内容', render: (_v, i) => (i.direction === '接收' ? i.summary.split('｜').map((t, k) => (k === 0 ? (t === '总公司' ? t : orgName(t)) : t)).join('｜') : i.summary) },
                { title: '金额（元）', width: 160, align: 'right', render: (_v, i) => <Amt v={i.amount} /> },
                { title: '关联单据', width: 150, render: (_v, i) => { const d = lc.docs.find((x) => x.id === i.docId); return d ? <DocLink doc={d} /> : i.ref ?? '—'; } },
                { title: '状态', width: 90, render: (_v, i) => <Tag color={i.status === '成功' ? 'success' : i.status === '失败' ? 'error' : 'processing'} style={{ marginInlineEnd: 0 }}>{i.status}</Tag> },
              ]} />
          )}
        </> },
      ]} />
      <AdjustModal open={!!adj} kind={adj ?? undefined} onClose={() => setAdj(null)} />
      <AllocateModal open={alloc} onClose={() => setAlloc(false)} />
    </div>
  );
}
