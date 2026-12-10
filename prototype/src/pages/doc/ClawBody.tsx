/** 追回冲销单正文：追回范围（原方案、原兑现单、原保单）、追回原因分类、追回方式与处理进度；追款方式在本页登记到账 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Descriptions, Input, Modal, Space, Table, Tag, Typography } from 'antd';
import type { Doc } from '@/types/lifecycle';
import { useLC, useAct } from '@/store/lifecycle';
import { useStore } from '@/store';
import { DocLink, Money, SchemeLink, Section } from '@/components/lc';
import { offsetState } from '@/utils/engine';
import { canOperate, settleNet, yuan } from '@/utils/lc';
import { sumMoney } from '@/utils/policyPayments';
import { CLAW_METHOD_TEXT, clawProgress, registerRefund } from '@/utils/settleView';

export default function ClawBody({ doc }: { doc: Doc }) {
  const nav = useNavigate();
  const { lc, user, can } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const p = doc.payload;
  const s = schemes.find((x) => x.id === doc.schemeIds[0]);
  const rt = lc.runtimes.find((r) => r.schemeId === doc.schemeIds[0]);
  const src = lc.docs.find((d) => d.id === p.settleDocId);
  const batch = lc.batches.find((b) => b.id === p.batchId);
  const rows = p.clawRows ?? [];
  const kinds = [...new Set(rows.map((r) => r.reason).filter(Boolean))];
  const progress = clawProgress(lc, doc);
  const off = p.method === '下期抵扣' && doc.status === 'approved' ? offsetState(lc, doc) : undefined;
  const refund = doc.log.find((l) => l.action === '登记追款到账');
  const canRefund = p.method === '追款' && doc.status === 'approved' && !refund && (can('settle.push') || doc.createdBy === user.id) && canOperate(user, doc.orgId, doc.channel);
  const srcRow = (rowId?: string, code?: string) => (src?.payload.rows ?? []).find((r) => r.id === rowId || r.agentCode === code);
  const policies = rows.filter((r) => r.policyNo).length;
  return (
    <>
      <Section title="追回冲销概况" extra={canRefund && <Button size="small" type="primary" onClick={() => { setText(''); setOpen(true); }}>登记追款到账</Button>}>
        <Descriptions size="small" column={3} items={[
          { key: 's', label: '原方案', children: <SchemeLink s={s} tab="settle" /> },
          { key: 'src', label: '原兑现单', children: src ? <Space size={6}><DocLink doc={src} /><span className="muted">{src.payload.period}，应兑 {yuan(settleNet(src))} 元</span></Space> : '未关联兑现单，按方案已兑现净额控制' },
          { key: 'amt', label: '追回金额', children: <b>{yuan(doc.amount)} 元</b> },
          { key: 'k', label: '追回原因分类', children: kinds.length ? kinds.map((k) => <Tag key={k}>{k}</Tag>) : '—' },
          { key: 'm', label: '追回方式', children: <span>{p.method}<span className="muted">　{CLAW_METHOD_TEXT[p.method ?? ''] ?? ''}</span></span> },
          { key: 'g', label: '处理进度', children: <Tag color={progress.color} style={{ marginInlineEnd: 0 }}>{progress.text}</Tag> },
          ...(p.method === '扣佣' && batch ? [{ key: 'b', label: '发放批次', children: <a onClick={() => nav(`/settlement?tab=batch&batch=${batch.id}`)}>{batch.no}</a> }] : []),
          ...(off ? [{ key: 'off', label: '抵扣记录', span: 3, children: off.docs.length ? <Space size={8} wrap>{off.docs.map((d) => <span key={d.id}><DocLink doc={d} />（{d.payload.period}）抵扣 {yuan(sumMoney((d.payload.offsets ?? []).filter((o) => o.docId === doc.id).map((o) => o.amount)))} 元</span>)}<span className="muted">待抵扣 {yuan(off.left)} 元</span></Space> : `尚未抵扣，待该方案后续期次兑现单生成时抵减实发金额；待抵扣 ${yuan(off.left)} 元` }] : []),
          ...(refund ? [{ key: 'rf', label: '到账登记', span: 3, children: `${refund.time}　${refund.user}　${refund.comment ?? ''}` }] : []),
          { key: 'r', label: '情况说明', span: 3, children: p.reason },
        ]} />
      </Section>
      <Section title={`追回明细（${rows.length} 笔${policies ? `，涉及 ${policies} 张保单` : ''}）`}>
        <Table size="small" rowKey={(r) => r.agentCode + r.policyNo + (r.rowId ?? '')} dataSource={rows} pagination={false}
          columns={[
            { title: '工号', dataIndex: 'agentCode', width: 110 }, { title: '姓名', dataIndex: 'name', width: 90 },
            { title: '原保单', render: (_v, r) => r.policyNo || <span className="muted">按人员追回</span> },
            { title: '追回原因', dataIndex: 'reason', width: 110 },
            { title: '原单应兑（元）', align: 'right', width: 140, render: (_v, r) => { const x = srcRow(r.rowId, r.agentCode); return x ? <Money v={sumMoney([x.amount, x.adjust])} /> : '—'; } },
            { title: '追回金额（元）', align: 'right', width: 140, render: (_v, r) => <Money v={r.amount} strong /> },
          ]}
          summary={() => (rows.length > 1 ? <Table.Summary.Row><Table.Summary.Cell index={0} colSpan={5}>合计</Table.Summary.Cell><Table.Summary.Cell index={1} align="right"><Money v={doc.amount} strong /></Table.Summary.Cell></Table.Summary.Row> : null)} />
        <Typography.Paragraph type="secondary" style={{ margin: '8px 0 0', fontSize: 12.5 }}>
          追回冲销单独立审批，挂原方案、原兑现单与原保单。追回金额不得超过方案已兑现净额（扣除其他在办追回），个人追回不超过其在原兑现单的应兑金额。审批通过后冲减方案已兑现金额与预算占用，对应额度释放回预算池{rt ? `；该方案当前已兑现净额 ${yuan(rt.settled)} 元、累计已追回 ${yuan(rt.clawed)} 元` : ''}。
        </Typography.Paragraph>
      </Section>
      <Modal title={`登记追款到账：${doc.no}`} open={open} okText="确定" cancelText="取消" onCancel={() => setOpen(false)} destroyOnHidden
        onOk={() => { if (act((c) => { registerRefund(c, doc.id, text); return true; }, '已登记追款到账')) setOpen(false); }}>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5 }}>线下收回款项 {yuan(doc.amount)} 元后登记。登记后本单处理完毕，登记内容记入办理记录。</Typography.Paragraph>
        <Input.TextArea aria-label="到账说明" rows={3} maxLength={200} showCount value={text} onChange={(e) => setText(e.target.value)} placeholder="到账日期、收款账户与凭证号" />
      </Modal>
    </>
  );
}
