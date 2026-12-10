/** 预算池明细：额度构成、余额构成、占用明细、预算流水、关联单据；办理额度下拨、调剂与方案预算追加、调减 */
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Breadcrumb, Button, Flex, Input, Result, Select, Space, Table, Tabs, Tag, Typography } from 'antd';
import { useLC } from '@/store/lifecycle';
import { useStore } from '@/store';
import { PageHeader, SchemeStatusTag, schemeStatusMeta } from '@/components/common';
import { BudgetBar, BudgetLegend, DocLink, DocStatusTag, DocTypeTag, Kpi, SchemeLink, Section } from '@/components/lc';
import { AdjustModal, AllocateModal, useAdjustKinds, type AdjustKind } from '@/components/budget/BudgetActions';
import { DOC_NAME, balanceOf, childOrgs, pct } from '@/utils/lc';
import { fmtRate, fmtWan, fmtYuan, poolRows, quotaOf } from '@/utils/analysis';
import { entryBy, entryNote, poolAlerts, poolDocs, schemeChain, yearState } from '@/utils/budgetView';
import { downloadCsv } from '@/utils/policyPayments';
import { orgName } from '@/mock/library';
import { userOf } from '@/mock/users';
import type { DocType } from '@/types/lifecycle';

const num: React.CSSProperties = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
/** 流水变动额：有变动显示带符号金额，无变动显示“—” */
const Delta = ({ v }: { v?: number }) => (v ? <span style={{ ...num, color: v > 0 ? '#111827' : '#dc2626' }}>{v > 0 ? '+' : '−'}{fmtYuan(Math.abs(v))}</span> : <span style={{ color: '#c0c4cc' }}>—</span>);
const Amt = ({ v, strong, color }: { v: number | null | undefined; strong?: boolean; color?: string }) => <span style={{ ...num, fontWeight: strong ? 600 : undefined, color }}>{fmtYuan(v)}</span>;
const QuotaItem = ({ sign, label, v, strong }: { sign?: string; label: string; v: number; strong?: boolean }) => (
  <>
    {sign && <span style={{ fontSize: 18, color: '#9ca3af', alignSelf: 'center' }}>{sign}</span>}
    <div style={{ minWidth: 150 }}>
      <div style={{ fontSize: 12.5, color: '#6b7280' }}>{label}</div>
      <div style={{ ...num, fontSize: 17, fontWeight: strong ? 600 : 500, color: v < 0 ? '#dc2626' : '#111827' }}>{fmtYuan(v)}<span style={{ fontSize: 12, fontWeight: 400, color: '#6b7280', marginLeft: 4 }}>元</span></div>
    </div>
  </>
);

export default function PoolDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { lc, user, can, today } = useLC();
  const { schemes } = useStore();
  const kinds = useAdjustKinds();
  const [alloc, setAlloc] = useState(false);
  const [adj, setAdj] = useState<{ kind: AdjustKind; schemeId?: string } | null>(null);
  const [tab, setTab] = useState('usage');
  const [fKind, setFKind] = useState<string[]>([]);
  const [fMonth, setFMonth] = useState<string>();
  const [fText, setFText] = useState('');
  const [fStatus, setFStatus] = useState<string>();
  const [fType, setFType] = useState<DocType>();
  const pool = lc.pools.find((p) => p.id === id);
  const sName = (sid?: string) => schemes.find((s) => s.id === sid)?.basic.name ?? '';
  // 流水按记账顺序累计，得到每笔变动后的可用余额（额度 − 预占 − 占用）
  const entries = useMemo(() => {
    let avail = 0;
    return lc.entries.filter((e) => e.poolId === id).map((e) => { avail += (e.d.total ?? 0) - (e.d.reserved ?? 0) - (e.d.occupied ?? 0); return { ...e, avail }; }).reverse();
  }, [lc.entries, id]);
  const netOf = useMemo(() => { const m = new Map<string, number>(); lc.entries.forEach((e) => { if (e.poolId === id && e.schemeId && e.d.settled) m.set(e.schemeId, (m.get(e.schemeId) ?? 0) + e.d.settled); }); return m; }, [lc.entries, id]);
  const related = useMemo(() => (id ? poolDocs(lc, id) : []), [lc, id]);
  if (!pool) return <Result status="404" title="预算池不存在" extra={<Button onClick={() => nav('/budget')}>返回预算池</Button>} />;
  const b = balanceOf(lc, pool.id);
  const q = quotaOf(lc, pool.id);
  const ys = yearState(pool.year, today);
  const manage = can('budget.manage') && user.orgId === pool.orgId && ys !== 'closed';
  const kids = childOrgs(pool.orgId);
  const low = lc.settings.alert.poolLow;
  const alert = ys === 'closed' ? undefined : poolAlerts(lc, schemes, poolRows(lc, [pool]), low)[0];
  const used = lc.runtimes.filter((r) => r.poolId === pool.id).map((rt) => ({ rt, s: schemes.find((x) => x.id === rt.schemeId) })).filter((x): x is { rt: typeof x.rt; s: NonNullable<typeof x.s> } => !!x.s && x.s.status !== 'archived');
  const usedShown = used.filter((x) => !fStatus || x.s.status === fStatus);
  const quotaEntries = entries.filter((e) => e.d.total);
  const flowShown = entries.filter((e) => (!fKind.length || fKind.includes(e.kind)) && (!fMonth || e.time.startsWith(fMonth)) && (!fText.trim() || `${sName(e.schemeId)}${e.note ?? ''}${lc.docs.find((d) => d.id === e.docId)?.no ?? ''}`.includes(fText.trim())));
  const relShown = related.filter((d) => !fType || d.type === fType);
  const canAdjust = (sid: string) => { const s = schemes.find((x) => x.id === sid); return ys !== 'closed' && !!s && ['approved', 'running', 'settling'].includes(s.status) && kinds.includes('追加'); };
  const statusName = (v: keyof typeof schemeStatusMeta) => schemeStatusMeta[v].text;

  const exportFlow = () => downloadCsv(`预算流水_${orgName(pool.orgId)}_${pool.channel}_${pool.subject}_${pool.year}.csv`, [
    ['时间', '事项', '额度变动', '预占变动', '占用变动', '释放', '预提变动', '兑现变动', '变动后可用余额', '关联方案', '关联单据', '说明', '经办'],
    ...flowShown.map((e) => [e.time, e.kind, e.d.total ?? 0, e.d.reserved ?? 0, e.d.occupied ?? 0, e.d.released ?? 0, e.d.accrued ?? 0, e.d.settled ?? 0, e.avail, sName(e.schemeId), lc.docs.find((d) => d.id === e.docId)?.no ?? '', entryNote(e), entryBy(e)]),
  ]);
  const exportUsed = () => downloadCsv(`占用明细_${orgName(pool.orgId)}_${pool.channel}_${pool.subject}_${pool.year}.csv`, [
    ['子方案', '机构', '状态', '现行预算', '预占', '预算占用', '预提余额', '已兑现净额', '已释放'],
    ...usedShown.map((x) => [x.s.basic.name, orgName(x.s.basic.orgId), statusName(x.s.status), x.rt.estimate ?? 0, x.rt.reserved, x.rt.occupied, x.rt.accrued, netOf.get(x.rt.schemeId) ?? 0, x.rt.released]),
  ]);

  return (
    <div className="page">
      <Breadcrumb style={{ marginBottom: 8 }} items={[{ title: <a onClick={() => nav('/budget')}>预算池</a> }, { title: pool.subject }]} />
      <PageHeader title={pool.subject} desc={`${orgName(pool.orgId)}｜${pool.channel}｜${pool.year}年度${ys === 'closed' ? '（年度已关闭）' : ys === 'advance' ? '（提前开放）' : ''}`}
        extra={<>
          {manage && kids.length > 0 && <Button onClick={() => setAlloc(true)}>下拨下级机构</Button>}
          {manage && <Button onClick={() => setAdj({ kind: '调剂' })}>额度调剂</Button>}
          {ys !== 'closed' && kinds.includes('追加') && <Button onClick={() => setAdj({ kind: '追加' })}>方案预算追加 / 调减</Button>}
        </>} />
      {ys === 'closed' && <Alert style={{ marginBottom: 12 }} type="info" showIcon title={`${pool.year} 年度预算已关闭：未使用额度 ${fmtYuan(b.available)} 元已于 ${pool.year}-12-31 作废，不结转下一年度`} />}
      {alert && <Alert style={{ marginBottom: 12 }} type="warning" showIcon title={`余额预警：可用余额 ${fmtYuan(b.available)} 元，占现有额度 ${pct(alert.rate)}，低于预警线 ${pct(low, 0)}`}
        description={<div style={{ fontSize: 13 }}>
          {alert.inflight.length > 0 && <div>在审单据（已预占）：{alert.inflight.map((d) => <span key={d.id} style={{ marginRight: 12 }}><DocLink doc={d} />　{d.title}</span>)}</div>}
          {alert.pending.length > 0 && <div>方案变更已批准、待办理预算追加：{alert.pending.map((x) => <span key={x.s.id} style={{ marginRight: 12 }}><SchemeLink s={x.s} tab="budget" />　需追加 {fmtYuan(x.need)} 元</span>)}</div>}
          {alert.blocked.length > 0 && <div>尚未立项、方案预算超过可用余额：{alert.blocked.map((x) => <span key={x.s.id} style={{ marginRight: 12 }}><SchemeLink s={x.s} />　{fmtYuan(x.need)} 元</span>)}</div>}
          <div className="muted">余额不足时不得立项或追加，可办理额度调剂或向上级申请下拨。</div>
        </div>} />}
      <div className="kpi-grid">
        <Kpi label="现有额度" value={fmtWan(b.total)} unit="万元" />
        <Kpi label="预占（审批中）" value={fmtWan(b.reserved)} unit="万元" />
        <Kpi label="已占用" value={fmtWan(b.occupied)} unit="万元" hint={`占额度 ${fmtRate(b.occupied, b.total)}`} />
        <Kpi label="预提余额" value={fmtWan(b.accrued)} unit="万元" hint="已预提尚未兑现" />
        <Kpi label="已兑现净额" value={fmtWan(b.settled)} unit="万元" hint={`执行率 ${fmtRate(b.settled, b.total)}（占额度）`} />
        <Kpi label={ys === 'closed' ? '年末作废额度' : '可用余额'} value={fmtWan(b.available)} unit="万元" color={ys === 'closed' ? undefined : alert ? '#dc2626' : '#059669'} hint={`累计释放回池 ${fmtWan(b.released)} 万元`} />
      </div>
      <Section title="额度构成">
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <QuotaItem label="系统划拨" v={q.assigned} />
          <QuotaItem sign="+" label="上级下拨" v={q.fromParent} />
          <QuotaItem sign="−" label="下拨下级" v={q.toChildren} />
          <QuotaItem sign="+" label="调剂净额（转入为正）" v={q.transfer} />
          {q.other !== 0 && <QuotaItem sign="+" label="其他变动" v={q.other} />}
          <QuotaItem sign="=" label="现有额度" v={q.total} strong />
        </div>
        <Table size="small" style={{ marginTop: 12 }} rowKey="id" dataSource={quotaEntries} pagination={false} locale={{ emptyText: '暂无额度变动' }}
          columns={[
            { title: '时间', width: 150, dataIndex: 'time' },
            { title: '来源', width: 110, dataIndex: 'kind' },
            { title: '额度变动（元）', width: 160, align: 'right', render: (_v, e) => <Delta v={e.d.total} /> },
            { title: '关联单据', width: 150, render: (_v, e) => <DocLink doc={lc.docs.find((d) => d.id === e.docId)} /> },
            { title: '说明', render: (_v, e) => entryNote(e) },
            { title: '经办', width: 220, render: (_v, e) => entryBy(e) },
          ]} />
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>由本预算池流水汇总；可用余额 = 现有额度 − 预占 − 已占用。</Typography.Text>
      </Section>
      <Section title="余额构成"><BudgetBar b={b} height={14} /><div style={{ marginTop: 8 }}><BudgetLegend /></div></Section>
      <Tabs activeKey={tab} onChange={setTab} items={[
        { key: 'usage', label: `占用明细（${used.length}）`, children: <>
          <Flex justify="space-between" align="center" style={{ marginBottom: 8 }}>
            <Select allowClear placeholder="全部状态" style={{ width: 140 }} value={fStatus} onChange={setFStatus} options={[...new Set(used.map((x) => x.s.status))].map((v) => ({ value: v, label: statusName(v) }))} />
            <Space><Typography.Text type="secondary" style={{ fontSize: 12 }}>金额单位：元</Typography.Text><Button size="small" onClick={exportUsed} disabled={!usedShown.length}>导出</Button></Space>
          </Flex>
          <Table size="small" rowKey={(x) => x.rt.schemeId} dataSource={usedShown} pagination={{ pageSize: 8, hideOnSinglePage: true }} locale={{ emptyText: '暂无方案占用' }}
            expandable={{ expandedRowRender: (x) => {
              const chain = schemeChain(lc, x.rt.schemeId);
              return (
                <div>
                  <div className="muted" style={{ fontSize: 12.5, marginBottom: 6 }}>单据链路（按发起时间）</div>
                  <Flex gap={6} wrap align="center">
                    {chain.map((d, i) => <Space key={d.id} size={6}>{i > 0 && <span style={{ color: '#9ca3af' }}>→</span>}<span style={{ border: '1px solid #e5e7eb', borderRadius: 6, padding: '2px 8px', background: '#fff', whiteSpace: 'nowrap' }}>{DOC_NAME[d.type]}{d.payload.adjustKind ? `·${d.payload.adjustKind}` : d.payload.month ? `·${d.payload.month}` : d.payload.period ? `·${d.payload.period}` : ''}　<DocLink doc={d} />　<DocStatusTag status={d.status} /></span></Space>)}
                    {chain.length === 0 && <span className="muted">暂无单据</span>}
                  </Flex>
                </div>
              );
            } }}
            columns={[
              { title: '子方案', render: (_v, x) => <SchemeLink s={x.s} tab="budget" /> },
              { title: '机构', width: 100, render: (_v, x) => orgName(x.s.basic.orgId) },
              { title: '状态', width: 80, render: (_v, x) => <SchemeStatusTag status={x.s.status} /> },
              { title: '现行预算', width: 112, align: 'right', render: (_v, x) => <Amt v={x.rt.estimate} /> },
              { title: '预占', width: 100, align: 'right', render: (_v, x) => <Amt v={x.rt.reserved} /> },
              { title: '预算占用', width: 112, align: 'right', render: (_v, x) => <Amt v={x.rt.occupied} /> },
              { title: '预提余额', width: 100, align: 'right', render: (_v, x) => <Amt v={x.rt.accrued} /> },
              { title: '已兑现净额', width: 112, align: 'right', render: (_v, x) => <Amt v={netOf.get(x.rt.schemeId) ?? 0} /> },
              { title: '已释放', width: 100, align: 'right', render: (_v, x) => <Amt v={x.rt.released} /> },
              { title: '操作', width: 84, render: (_v, x) => (canAdjust(x.rt.schemeId) ? <a onClick={() => setAdj({ kind: '追加', schemeId: x.rt.schemeId })}>预算调整</a> : null) },
            ]}
            summary={() => (usedShown.length > 1 ? <Table.Summary.Row style={{ background: '#fafafa' }}>{['', <b>合计</b>, '', '', ...(['estimate', 'reserved', 'occupied', 'accrued'] as const).map((k) => <Amt v={usedShown.reduce((a, x) => a + (x.rt[k] ?? 0), 0)} strong />), <Amt v={usedShown.reduce((a, x) => a + (netOf.get(x.rt.schemeId) ?? 0), 0)} strong />, <Amt v={usedShown.reduce((a, x) => a + x.rt.released, 0)} strong />, ''].map((c, i) => <Table.Summary.Cell key={i} index={i} align={i > 3 ? 'right' : undefined}>{c}</Table.Summary.Cell>)}</Table.Summary.Row> : null)} />
        </> },
        { key: 'flow', label: `预算流水（${entries.length}）`, children: <>
          <Flex justify="space-between" align="center" style={{ marginBottom: 8 }} wrap gap={8}>
            <Space wrap>
              <Select mode="multiple" allowClear placeholder="全部事项" style={{ minWidth: 200 }} maxTagCount={2} value={fKind} onChange={setFKind} options={[...new Set(entries.map((e) => e.kind))].map((v) => ({ value: v, label: v }))} />
              <Select allowClear placeholder="全部月份" style={{ width: 130 }} value={fMonth} onChange={setFMonth} options={[...new Set(entries.map((e) => e.time.slice(0, 7)))].map((v) => ({ value: v, label: v }))} />
              <Input allowClear placeholder="方案、单据编号或说明" style={{ width: 220 }} value={fText} onChange={(e) => setFText(e.target.value)} />
              <Typography.Text type="secondary" style={{ fontSize: 13 }}>{flowShown.length} 笔</Typography.Text>
            </Space>
            <Button size="small" onClick={exportFlow} disabled={!flowShown.length}>导出</Button>
          </Flex>
          <Table size="small" rowKey="id" dataSource={flowShown} pagination={{ pageSize: 12, hideOnSinglePage: true }} scroll={{ x: 'max-content' }} locale={{ emptyText: '没有符合条件的预算流水' }}
            columns={[
              { title: '时间', width: 150, dataIndex: 'time', fixed: 'left' },
              { title: '事项', width: 100, dataIndex: 'kind', fixed: 'left' },
              { title: '额度（元）', width: 140, align: 'right', render: (_v, e) => <Delta v={e.d.total} /> },
              { title: '预占（元）', width: 130, align: 'right', render: (_v, e) => <Delta v={e.d.reserved} /> },
              { title: '占用（元）', width: 130, align: 'right', render: (_v, e) => <Delta v={e.d.occupied} /> },
              { title: '释放（元）', width: 130, align: 'right', render: (_v, e) => <Delta v={e.d.released} /> },
              { title: '预提（元）', width: 130, align: 'right', render: (_v, e) => <Delta v={e.d.accrued} /> },
              { title: '兑现（元）', width: 130, align: 'right', render: (_v, e) => <Delta v={e.d.settled} /> },
              { title: '变动后可用余额（元）', width: 170, align: 'right', render: (_v, e) => <Amt v={e.avail} strong color={e.avail < 0 ? '#dc2626' : undefined} /> },
              { title: '关联方案', render: (_v, e) => (e.schemeId ? <SchemeLink s={schemes.find((x) => x.id === e.schemeId)} tab="budget" /> : entryNote(e)) },
              { title: '关联单据', width: 140, render: (_v, e) => <DocLink doc={lc.docs.find((d) => d.id === e.docId)} /> },
              { title: '经办', width: 200, render: (_v, e) => entryBy(e) },
            ]} />
        </> },
        { key: 'docs', label: `关联单据（${related.length}）`, children: <>
          <Flex style={{ marginBottom: 8 }} gap={8} align="center">
            <Select allowClear placeholder="全部单据类型" style={{ width: 160 }} value={fType} onChange={setFType} options={[...new Set(related.map((d) => d.type))].map((v) => ({ value: v, label: DOC_NAME[v] }))} />
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>在本预算池记过账或内容指向本预算池的全部单据。</Typography.Text>
          </Flex>
          <Table size="small" rowKey="id" dataSource={relShown} pagination={{ pageSize: 10, hideOnSinglePage: true }} scroll={{ x: 'max-content' }} locale={{ emptyText: '暂无关联单据' }}
            columns={[
              { title: '单据编号', width: 150, render: (_v, d) => <DocLink doc={d} /> },
              { title: '类型', width: 130, render: (_v, d) => <Space size={4}><DocTypeTag type={d.type} />{d.payload.adjustKind && <Tag style={{ marginInlineEnd: 0 }}>{d.payload.adjustKind}</Tag>}</Space> },
              { title: '事项', render: (_v, d) => d.title },
              { title: '金额（元）', width: 150, align: 'right', render: (_v, d) => <Amt v={d.amount} /> },
              { title: '本池记账（笔）', width: 110, align: 'right', render: (_v, d) => entries.filter((e) => e.docId === d.id).length },
              { title: '发起', width: 190, render: (_v, d) => `${userOf(d.createdBy)?.name ?? ''}　${(d.submittedAt ?? d.createdAt).slice(0, 16)}` },
              { title: '状态', width: 90, render: (_v, d) => <DocStatusTag status={d.status} /> },
            ]} />
        </> },
      ]} />
      <AllocateModal open={alloc} onClose={() => setAlloc(false)} poolId={pool.id} />
      <AdjustModal open={!!adj} kind={adj?.kind} schemeId={adj?.schemeId} poolId={pool.id} onClose={() => setAdj(null)} />
    </div>
  );
}
