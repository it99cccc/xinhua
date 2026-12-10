import { AccrualExecution } from './AccrualExecution';
/** 预提单的计提依据、冲回与计提、SAP 推送汇总、人工调整记录：月度预提页与预提单正文共用 */
import { Table, Tag, Typography } from 'antd';
import type { Doc, DocPayload } from '@/types/lifecycle';
import { useLC } from '@/store/lifecycle';
import { useStore } from '@/store';
import { SchemeLink, Section } from '@/components/lc';
import { pct } from '@/utils/lc';
import { fmtYuan } from '@/utils/analysis';
import { basisRows, pairOf, sapIface, sapRows, type Pair } from '@/utils/accrualView';
import { orgName } from '@/mock/library';

type Line = NonNullable<DocPayload['accrual']>[number];
const num: React.CSSProperties = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const Amt = ({ v, strong, color }: { v: number | null | undefined; strong?: boolean; color?: string }) => <span style={{ ...num, fontWeight: strong ? 600 : undefined, color }}>{fmtYuan(v)}</span>;
const Signed = ({ v }: { v: number }) => (v ? <span style={{ ...num, color: v < 0 ? '#dc2626' : '#d97706' }}>{v > 0 ? '+' : '−'}{fmtYuan(Math.abs(v))}</span> : <span style={{ color: '#c0c4cc' }}>—</span>);

/** 全冲全提：冲回上次有效预提与本批次计提成对列示 */
export function PairBlock({ pair }: { pair: Pair }) {
  const Item = ({ sign, label, v, color, strong }: { sign?: string; label: string; v: number; color?: string; strong?: boolean }) => (
    <>
      {sign && <span style={{ fontSize: 18, color: '#9ca3af', alignSelf: 'center' }}>{sign}</span>}
      <div style={{ minWidth: 170 }}>
        <div style={{ fontSize: 12.5, color: '#6b7280' }}>{label}</div>
        <div style={{ ...num, fontSize: 17, fontWeight: strong ? 600 : 500, color: color ?? '#111827' }}>{fmtYuan(v)}<span style={{ fontSize: 12, fontWeight: 400, color: '#6b7280', marginLeft: 4 }}>元</span></div>
      </div>
    </>
  );
  return (
    <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'flex-end' }}>
      <Item label="冲回上次有效预提" v={-pair.reverse || 0} color={pair.reverse ? '#dc2626' : undefined} />
      <Item sign="+" label="本批次计提" v={pair.accrue} />
      <Item sign="=" label="预提余额净变动" v={pair.net} strong color={pair.net < 0 ? '#dc2626' : undefined} />
    </div>
  );
}

/** 计提依据：每个子方案的预算占用、时间进度、累计应计、已兑现、系统计算、调整、本批次计提、冲回上月 */
export function BasisTable({ lines, month, cutoff }: { lines: Line[]; month: string; cutoff?: string }) {
  const { lc } = useLC();
  const { schemes } = useStore();
  const rows = basisRows(lc, schemes, lines, month, cutoff);
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((a, r) => a + f(r), 0);
  const snapshotTotal = (key: 'occupied' | 'due' | 'settled') => rows.some((r) => r[key] == null) ? null : sum((r) => r[key] ?? 0);
  return (
    <Table size="small" rowKey={(r) => r.line.schemeId} dataSource={rows} pagination={false} scroll={{ x: 'max-content' }} locale={{ emptyText: '没有需要预提的子方案' }}
      columns={[
        { title: '子方案', render: (_v, r) => <SchemeLink s={r.s} tab="settle" /> },
        { title: '预算科目', width: 190, render: (_v, r) => r.subject },
        { title: '依据', width: 80, render: (_v, r) => <Tag color={r.line.basis === '实际数' ? 'green' : 'gold'} style={{ marginInlineEnd: 0 }}>{r.line.basis}</Tag> },
        { title: '预算占用（元）', width: 130, align: 'right', render: (_v, r) => <Amt v={r.occupied} /> },
        { title: '时间进度', width: 90, align: 'right', render: (_v, r) => <span style={num}>{r.progress == null ? '—' : pct(r.progress, 0)}</span> },
        { title: '累计应计（元）', width: 130, align: 'right', render: (_v, r) => <Amt v={r.due} /> },
        { title: '已兑现（元）', width: 120, align: 'right', render: (_v, r) => <Amt v={r.settled} /> },
        { title: '系统计算（元）', width: 130, align: 'right', render: (_v, r) => <Amt v={r.line.calc} /> },
        { title: '人工调整（元）', width: 120, align: 'right', render: (_v, r) => <Signed v={r.manual} /> },
        ...(rows.some((r) => r.recheck) ? [{ title: '通过时核定（元）', width: 130, align: 'right' as const, render: (_v: unknown, r: (typeof rows)[number]) => <Signed v={r.recheck} /> }] : []),
        { title: '本批次计提（元）', width: 130, align: 'right', render: (_v, r) => <Amt v={r.line.final} strong /> },
        { title: '冲回上月（元）', width: 130, align: 'right', render: (_v, r) => <Amt v={r.line.prev} color={r.line.prev ? '#dc2626' : undefined} /> },
      ]}
      summary={() => (rows.length > 1 ? (
        <Table.Summary.Row style={{ background: '#fafafa' }}>
          {[<b>合计</b>, '', '', <Amt v={snapshotTotal('occupied')} strong />, '', <Amt v={snapshotTotal('due')} strong />, <Amt v={snapshotTotal('settled')} strong />, <Amt v={sum((r) => r.line.calc)} strong />, <Signed v={sum((r) => r.manual)} />, ...(rows.some((r) => r.recheck) ? [<Signed v={sum((r) => r.recheck)} />] : []), <Amt v={sum((r) => r.line.final)} strong />, <Amt v={sum((r) => r.line.prev)} strong />]
            .map((c, i) => <Table.Summary.Cell key={i} index={i} align={i > 2 ? 'right' : undefined}>{c}</Table.Summary.Cell>)}
        </Table.Summary.Row>
      ) : null)} />
  );
}

/** SAP 推送汇总：机构、渠道、预算科目、财务科目、成本中心 */
export function SapTable({ lines }: { lines: Line[] }) {
  const { lc } = useLC();
  const rows = sapRows(lc, lines);
  return (
    <Table size="small" rowKey="key" dataSource={rows} pagination={false} scroll={{ x: 'max-content' }} locale={{ emptyText: '没有推送内容' }}
      columns={[
        { title: '机构', width: 120, render: (_v, r) => orgName(r.orgId) },
        { title: '渠道', width: 70, dataIndex: 'channel' },
        { title: '预算科目', width: 200, dataIndex: 'subject' },
        { title: '财务科目', width: 240, render: (_v, r) => (r.account === '未配置' ? <Typography.Text type="danger">未配置</Typography.Text> : r.account) },
        { title: '成本中心', width: 170, render: (_v, r) => (r.costCenter === '未配置' ? <Typography.Text type="danger">未配置</Typography.Text> : r.costCenter) },
        { title: '归集子方案（个）', width: 120, align: 'right', dataIndex: 'schemes' },
        { title: '冲回上月（元）', width: 130, align: 'right', render: (_v, r) => <Amt v={r.reverse} color={r.reverse ? '#dc2626' : undefined} /> },
        { title: '本批次计提（元）', width: 130, align: 'right', render: (_v, r) => <Amt v={r.accrue} strong /> },
      ]}
      summary={() => (rows.length > 1 ? (
        <Table.Summary.Row style={{ background: '#fafafa' }}>
          {[<b>合计</b>, '', '', '', '', rows.reduce((a, r) => a + r.schemes, 0), <Amt v={rows.reduce((a, r) => a + r.reverse, 0)} strong />, <Amt v={rows.reduce((a, r) => a + r.accrue, 0)} strong />].map((c, i) => <Table.Summary.Cell key={i} index={i} align={i > 4 ? 'right' : undefined}>{c}</Table.Summary.Cell>)}
        </Table.Summary.Row>
      ) : null)} />
  );
}

/** 凭证回写状态 */
export function VoucherLine({ doc }: { doc: Doc }) {
  const { lc } = useLC();
  const i = sapIface(lc, doc);
  if (doc.status !== 'approved') return <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>审批通过后按上表汇总推送 SAP，报文不含方案编号与明细；SAP 返回的凭证号回写到本单。</Typography.Text>;
  return (
    <Typography.Text style={{ fontSize: 13 }}>
      <Tag color={i?.status === '成功' ? 'success' : i?.status === '失败' ? 'error' : 'processing'}>{i ? `推送${i.status}` : '无推送记录'}</Tag>
      {i && <span className="muted">推送时间 {i.time}　</span>}
      {doc.payload.voucher ? <>凭证号 <b>{doc.payload.voucher}</b> 已回写</> : '凭证号尚未回写'}
    </Typography.Text>
  );
}

/** 人工调整与核定记录 */
export function AdjustTrail({ doc }: { doc: Doc }) {
  const { schemes } = useStore();
  const logs = doc.log.filter((l) => l.action === '调整预提金额');
  const rechecks = (doc.payload.accrual ?? []).filter((l) => l.recheck);
  if (!logs.length && !rechecks.length) return <Typography.Text type="secondary">本单各子方案均按系统计算结果预提，未作人工调整。</Typography.Text>;
  return (
    <Table size="small" rowKey="k" pagination={false}
      dataSource={[
        ...logs.map((l, i) => ({ k: `l${i}`, time: l.time, user: l.user, kind: '人工调整', text: l.comment ?? '' })),
        ...rechecks.map((l) => ({ k: `r${l.schemeId}`, time: doc.finishedAt ?? '', user: '系统', kind: '通过时核定', text: `${schemes.find((s) => s.id === l.schemeId)?.basic.name ?? ''}：${fmtYuan(l.submitted)} → ${fmtYuan(l.final)} 元；${l.recheck}` })),
      ]}
      columns={[{ title: '时间', width: 150, dataIndex: 'time' }, { title: '类型', width: 100, dataIndex: 'kind' }, { title: '调整内容与原因', dataIndex: 'text' }, { title: '操作人', width: 220, dataIndex: 'user' }]} />
  );
}

/** 预提单正文的补充段：冲回与计提、计提依据、SAP 推送汇总、调整记录 */
export function AccrualDocExtra({ doc }: { doc: Doc }) {
  const lines = doc.payload.accrual ?? [];
  const month = doc.payload.month ?? '';
  return (
    <>
      <AccrualExecution doc={doc} />
      <Section title="冲回与计提（全冲全提）">
        <PairBlock pair={pairOf(lines)} />
        <Typography.Paragraph type="secondary" style={{ margin: '8px 0 0', fontSize: 12.5 }}>本批次先全额冲回上次有效预提余额，再按截至 {doc.payload.accrualCutoff ?? `${month} 月末`} 的未兑现应计金额全额计提；已兑现核销的部分在核销时已冲减预提余额，不再重复冲回。</Typography.Paragraph>
      </Section>
      <Section title="计提依据" extra={<span className="muted">系统计算 = 累计应计 − 已兑现，且不超过未兑现占用</span>}><BasisTable lines={lines} month={month} cutoff={doc.payload.accrualCutoff} /></Section>
      <Section title="SAP 推送汇总" extra={doc.payload.voucher && <Tag color="success" style={{ marginInlineEnd: 0 }}>SAP 凭证 {doc.payload.voucher}</Tag>}>
        <SapTable lines={lines} />
        <div style={{ marginTop: 8 }}><VoucherLine doc={doc} /></div>
      </Section>
      <Section title="人工调整记录"><AdjustTrail doc={doc} /></Section>
    </>
  );
}
