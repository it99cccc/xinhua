import demoCsv from '../../assets/荣耀单件奖-手工兑现演示.csv?raw';
import { useState } from 'react';
import { Alert, App, Button, Flex, Form, Input, InputNumber, Modal, Space, Table, Tag, Typography } from 'antd';
import { Link } from 'react-router-dom';
import type { Doc, SettleRow } from '@/types/lifecycle';
import type { Scheme } from '@/types/scheme';
import { useLC } from '@/store/lifecycle';
import { clock } from '@/store/boot';
import { adjustSettleRow, importSettleDetails, type Ctx } from '@/utils/engine';
import { exampleDraft, paymentExample } from '@/mock/settlementExamples';
import { Section, Money, Kpi } from '@/components/lc';
import { sumMoney } from '@/utils/policyPayments';
import { yuan } from '@/utils/lc';
import { PolicyDetail, PolicyImport } from './PolicyDetail';

export default function SettlementPractice({ source, scheme, importDemo }: { source: Doc; scheme: Scheme; importDemo: boolean }) {
  const { lc, user } = useLC();
  const { message, modal } = App.useApp();
  const key = 'xinhua-settle-practice-v1:' + source.id + ':' + user.id + (importDemo ? ':import' : '');
  const single = paymentExample(source) === 'single';
  const [form] = Form.useForm();
  const [row, setRow] = useState<SettleRow>();
  const [upload, setUpload] = useState(false);
  // 在独立的草稿上走正式的调整和导入函数；经办演示无须回写原单、预算或发放批次。
  const context = (draft: Doc): Ctx => ({ user, now: clock(), w: { schemes: [scheme], lc: { ...lc, docs: [draft] } } });
  const initial = (waiting = false) => {
    const draft = exampleDraft(source, scheme, user.id);
    if (draft && importDemo) {
      Object.assign(draft.payload, { rows: [], orgRows: [], people: 0 });
      draft.amount = 0;
      if (!waiting) importSettleDetails(context(draft), draft.id, '荣耀单件奖-手工兑现演示.csv', demoCsv);
    }
    if (draft && !single) adjustSettleRow(context(draft), draft.id, draft.payload.rows![0].id, 200, '演示：复核后核增 200 元，按原保单业绩占比分摊');
    return draft;
  };
  const [draft, setDraft] = useState<Doc | undefined>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const saved: Doc = JSON.parse(raw);
        if (saved.id === source.id + '-practice' && saved.createdBy === user.id && Array.isArray(saved.payload.rows)) return saved;
      }
    } catch { /* 浏览器未保存演示草稿 */ }
    return initial();
  });
  if (!draft) return <Alert type="warning" title="当前方案或原单缺少本示例使用的奖励项、档位或人员明细" action={<Link to={'/docs/' + source.id}>返回原单</Link>} />;
  const rows = draft.payload.rows ?? [];
  const update = (apply: (ctx: Ctx, id: string) => void) => {
    const next = structuredClone(draft);
    try {
      apply(context(next), next.id);
      localStorage.setItem(key, JSON.stringify(next));
      setDraft(next); return true;
    } catch (e) { message.error(e instanceof Error ? e.message : '演示草稿保存失败'); return false; }
  };
  return <div className="page">
    <Space wrap><Link to={'/docs/' + source.id}>← 返回原兑现单 {source.no}</Link><Tag color="blue">客户演示草稿</Tag></Space>
    <Flex justify="space-between" align="center" wrap gap={8} style={{margin:'12px 0'}}>
      <Typography.Title level={4} style={{margin:0}}>{source.title.split('｜')[0]}</Typography.Title>
      <Space wrap>
        <Button onClick={() => modal.confirm({title:'恢复本单的初始演示数据？',content:importDemo ? '清空本演示草稿，回到导入之前。' : '本次演示中的导入和调整将由初始样本替换。',okText:'恢复示例',cancelText:'取消',onOk:() => { const next = initial(importDemo); if (next) { localStorage.setItem(key, JSON.stringify(next)); setDraft(next); } }})}>{importDemo ? '从空清单重新演示' : '恢复示例'}</Button>
        <Button type="primary" onClick={() => setUpload(true)}>导入逐单兑现清单</Button>
      </Space>
    </Flex>
    <Typography.Paragraph type="secondary">{importDemo ? '手工兑现样本取自随附 CSV，按工号和奖励项汇总。可从空清单重新演示选择文件、核对与导入。' : '沿用原方案的奖励档位和原单两位人员，使用模拟保费，假设已满足参加条件。'}操作仅保存在本浏览器的演示草稿。</Typography.Paragraph>
    <div className="kpi-grid">
      <Kpi label={draft.payload.source === 'import' ? '清单核定金额' : '按奖励档位计算'} value={yuan(sumMoney(rows.map(r => r.amount)))} unit="元" />
      <Kpi label="手动调整" value={yuan(sumMoney(rows.map(r => r.adjust)))} unit="元" />
      <Kpi label="调整后应兑" value={yuan(draft.amount)} unit="元" />
      <Kpi label="兑现人数" value={draft.payload.people ?? 0} unit="人" />
    </div>
    <Section title="人员兑现明细" extra={draft.payload.importNote && <Tag color="blue">{draft.payload.importNote}</Tag>}>
      <Table size="small" rowKey="id" dataSource={rows} pagination={false} columns={[
        {title:'姓名',dataIndex:'name'},{title:'机构',dataIndex:'org'},{title:'计入业绩',align:'right',render:(_,r)=>yuan(r.measure)},
        {title:'原奖励（元）',align:'right',render:(_,r)=>yuan(r.amount)},{title:'调整（元）',align:'right',render:(_,r)=>yuan(r.adjust)},
        {title:'应兑（元）',align:'right',render:(_,r)=><Money v={sumMoney([r.amount,r.adjust])} strong/>},
        {title:'操作',render:(_,r)=><Button type="link" onClick={()=>{form.setFieldsValue({delta:r.adjust,reason:r.reason});setRow(r);}}>特殊调整</Button>},
      ]}/>
    </Section>
    <PolicyDetail rows={rows} filename={source.no + '-演示到单明细.csv'} note={draft.payload.source === 'import' ? '原奖励取自导入清单的每一张保单。' : single ? '每张保单独立判档，再汇总到人。' : '先将个人累计保费对应的奖励按各单业绩分摊，调整额沿用同一比例。'} />
    {!!draft.log.length && <Section title="办理记录">{draft.log.slice().reverse().map((l,i)=><p key={i}>{l.time}　{l.user}　<b>{l.action}</b>　{l.comment}</p>)}</Section>}
    {upload && <PolicyImport rewards={scheme.rewards.map(r=>r.name)} example={single} onCancel={()=>setUpload(false)}
      onSave={(name,text)=>update((c,id)=>importSettleDetails(c,id,name,text))}/>}
    <Modal title={`特殊调整 · ${row?.name ?? ''}`} open={!!row} okText="保存调整" cancelText="取消" onCancel={()=>setRow(undefined)}
      onOk={async()=>{const v = await form.validateFields(); if(row && update((c,id)=>adjustSettleRow(c,id,row.id,v.delta,v.reason))) setRow(undefined);}}>
      <Form layout="vertical" form={form}><Form.Item label="调整金额（元，调减填负数）" name="delta" rules={[{required:true}]}><InputNumber precision={2} style={{width:'100%'}}/></Form.Item>
        <Form.Item label="调整原因" name="reason" rules={[{required:true,whitespace:true}]}><Input.TextArea maxLength={200}/></Form.Item></Form>
    </Modal>
  </div>;
}
