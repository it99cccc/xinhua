/** 预算调整单、额度下拨单正文的补充段：对预算池可用余额的影响、方案预算变化、回写预算管理系统的记录 */
import { useNavigate } from 'react-router-dom';
import { Descriptions, Table, Tag, Typography } from 'antd';
import type { Doc } from '@/types/lifecycle';
import { useLC } from '@/store/lifecycle';
import { useStore } from '@/store';
import { DocLink, Section } from '@/components/lc';
import { poolName, yuan } from '@/utils/lc';
import { fmtYuan } from '@/utils/analysis';
import { docEffects } from '@/utils/budgetView';

const num: React.CSSProperties = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };

export function BudgetDocExtra({ doc }: { doc: Doc }) {
  const nav = useNavigate();
  const { lc } = useLC();
  const { schemes } = useStore();
  const p = doc.payload;
  const effects = docEffects(lc, doc, poolName);
  const sync = lc.ifaces.filter((i) => i.docId === doc.id && i.system === '预算管理系统');
  const rt = doc.type === 'adjust' && p.adjustKind !== '调剂' ? lc.runtimes.find((r) => r.schemeId === doc.schemeIds[0]) : undefined;
  const s = rt && schemes.find((x) => x.id === rt.schemeId);
  const done = doc.status === 'approved';
  const sign = p.adjustKind === '调减' ? -1 : 1;
  // 现行预算：审批通过后已含本单；未通过时为办理前数
  const before = rt ? (done ? (rt.estimate ?? 0) - sign * doc.amount : rt.estimate ?? 0) : 0;
  const change = rt && lc.docs.filter((d) => d.type === 'change' && d.schemeIds[0] === rt.schemeId && d.status === 'approved' && d.payload.amountAfter != null).sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))[0];
  return (
    <>
      {rt && s && <Section title="方案预算变化">
        <Descriptions size="small" column={{ xs: 1, md: 4 }} items={[
          { key: 'o', label: '原立项预算', children: <span style={num}>{yuan(rt.origEstimate)} 元</span> },
          { key: 'b', label: '调整前现行预算', children: <span style={num}>{yuan(before)} 元</span> },
          { key: 'd', label: `本次${p.adjustKind}`, children: <b style={{ ...num, color: sign < 0 ? '#dc2626' : undefined }}>{sign < 0 ? '−' : '+'}{yuan(doc.amount)} 元</b> },
          { key: 'a', label: done ? '调整后现行预算' : '审批通过后现行预算', children: <b style={num}>{yuan(before + sign * doc.amount)} 元</b> },
        ]} />
        {change && <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>关联方案变更单 <DocLink doc={change} />：批准的变更后预算 {yuan(change.payload.amountAfter)} 元。现行预算与预算占用以预算调整单审批通过为准。</Typography.Text>}
      </Section>}
      <Section title="预算池额度变化" extra={<span className="muted">{doc.type === 'adjust' && p.adjustKind === '调减' ? '审批通过时核减占用' : '提交即预占，审批通过入账，退回或撤回释放'}</span>}>
        <Table size="small" rowKey="key" dataSource={effects} pagination={false} scroll={{ x: 'max-content' }}
          columns={[
            { title: '预算池', render: (_v, e) => (e.poolId ? <a onClick={() => nav(`/budget/pools/${e.poolId}`)}>{e.label}</a> : e.label) },
            { title: '办理前可用余额（元）', width: 170, align: 'right', render: (_v, e) => <span style={num}>{fmtYuan(e.before)}</span> },
            { title: '本单变动（元）', width: 150, align: 'right', render: (_v, e) => (e.delta ? <span style={{ ...num, color: e.delta < 0 ? '#dc2626' : '#059669' }}>{e.delta > 0 ? '+' : '−'}{fmtYuan(Math.abs(e.delta))}</span> : '—') },
            { title: '办理后可用余额（元）', width: 170, align: 'right', render: (_v, e) => <b style={num}>{fmtYuan(e.after)}</b> },
            { title: '记账状态', width: 170, render: (_v, e) => <Tag color={e.state === '已入账' ? 'success' : e.state === '预占中' ? 'gold' : 'default'} style={{ marginInlineEnd: 0 }}>{e.state}</Tag> },
          ]} />
      </Section>
      <Section title="回写预算管理系统">
        {sync.length === 0 ? <Typography.Text type="secondary">{['rejected', 'withdrawn', 'voided'].includes(doc.status) ? '单据未通过，不回写。' : '审批通过后，本单结果回写预算管理系统。'}</Typography.Text> : (
          <Table size="small" rowKey="id" dataSource={sync} pagination={false}
            columns={[
              { title: '回写时间', width: 150, dataIndex: 'time' },
              { title: '业务', width: 130, dataIndex: 'biz' },
              { title: '内容', dataIndex: 'summary' },
              { title: '金额（元）', width: 150, align: 'right', render: (_v, i) => <span style={num}>{fmtYuan(i.amount)}</span> },
              { title: '状态', width: 90, render: (_v, i) => <Tag color={i.status === '成功' ? 'success' : i.status === '失败' ? 'error' : 'processing'} style={{ marginInlineEnd: 0 }}>{i.status}</Tag> },
            ]} />
        )}
      </Section>
    </>
  );
}
