import { useState } from 'react';
import { Alert, Button, Descriptions, Input, Select, Space, Table, Tag, Typography } from 'antd';
import { useSearchParams } from 'react-router-dom';
import { useAct, useLC } from '@/store/lifecycle';
import { useStore } from '@/store';
import type { Doc } from '@/types/lifecycle';
import { retryAccrualTarget } from '@/utils/executionOperations';
import { canOperate, monthEnd, yuan } from '@/utils/lc';
import { downloadCsv } from '@/utils/policyPayments';
import { Section } from '@/components/lc';

export function AccrualExecution({ doc }: { doc: Doc }) {
  const { lc, user } = useLC(); const { schemes } = useStore(); const act = useAct(); const [sp] = useSearchParams();
  const [scheme, setScheme] = useState<string | undefined>(() => doc.schemeIds.includes(sp.get('scheme') ?? '') ? sp.get('scheme')! : undefined);
  const [search, setSearch] = useState('');
  const details = doc.payload.accrualDetails;
  const rows = (details ?? []).filter(r => (!scheme || r.schemeId === scheme) && (!search || `${r.agentCode} ${r.name} ${r.businessNo} ${r.item}`.includes(search)));
  const total = (details ?? []).reduce((v, r) => v + r.amount, 0);
  const uncovered = doc.payload.accrualSnapshots?.reduce((v, r) => v + r.uncovered, 0) ?? 0;
  const pushable = doc.status === 'approved' && user.role === 'finance' && canOperate(user, doc.orgId, doc.channel);
  const exportRows = () => downloadCsv(`预提人事单明细-${doc.no}.csv`, [
    ['子方案', '规则版本', '人员/机构编号', '姓名/机构', '所属机构', '事项/奖励项', '业务单据', '累计应计（元）', '分摊已兑（元）', '本期预提（元）', '来源'],
    ...rows.map(r => [schemes.find(s => s.id === r.schemeId)?.basic.name ?? r.schemeId, r.version, r.agentCode, r.name, r.org, r.item, r.businessNo, r.due, r.settled, r.amount, r.source]),
  ]);
  return <>
    <Section title="预提批次与计算快照">
      <Descriptions size="small" column={3} items={[
        { key: 'kind', label: '触发类型', children: doc.payload.accrualKind === 'temporary' ? '关键节点临时预提' : '月度定期预提' },
        { key: 'cutoff', label: '统计截止日', children: doc.payload.accrualCutoff ?? monthEnd(doc.payload.month!) },
        { key: 'reason', label: '触发依据', children: doc.payload.accrualTrigger ?? '月末定期计提' },
      ]} />
      {uncovered > 0 && <Alert style={{ marginTop: 12 }} showIcon type="warning" title={`生成时未覆盖应计差额 ${yuan(uncovered)} 元，请核对预算上限及后续调整。`} />}
      {!!doc.payload.accrualSnapshots?.length && <Table style={{ marginTop: 12 }} size="small" rowKey="schemeId" pagination={false} dataSource={doc.payload.accrualSnapshots} columns={[
        { title: '子方案', render: (_, r) => schemes.find(s => s.id === r.schemeId)?.basic.name ?? r.schemeId }, { title: '规则版', render: (_, r) => `v${r.version}` },
        { title: '累计应计（元）', align: 'right', render: (_, r) => yuan(r.due) }, { title: '当时已兑（元）', align: 'right', render: (_, r) => yuan(r.settled) },
        { title: '当时有效预提（元）', align: 'right', render: (_, r) => yuan(r.previous) },
      ]} />}
    </Section>
    <Section title={`人—事—单明细（${rows.length} 条）`} extra={<Button disabled={!rows.length} onClick={exportRows}>导出当前明细</Button>}>
      {!details ? <Alert type="info" showIcon title="历史批次未保存到人事单快照，不使用当前数据补造历史明细。新生成批次将留存明细与规则版本。" /> : <>
        <Space wrap style={{ marginBottom: 12 }}><Select aria-label="预提子方案" allowClear placeholder="全部子方案" style={{ width: 300 }} value={scheme} onChange={setScheme} options={doc.schemeIds.map(id => ({ value: id, label: schemes.find(s => s.id === id)?.basic.name ?? id }))} /><Input aria-label="预提明细搜索" placeholder="人员、事项或业务单号" value={search} onChange={e => setSearch(e.target.value)} allowClear /><Tag color={Math.abs(total - doc.amount) < .01 ? 'green' : 'red'}>明细合计 {yuan(total)} 元 / 单据 {yuan(doc.amount)} 元</Tag></Space>
        <Typography.Paragraph type="secondary">已兑现按本批次应计明细分配，人工调整按应计权重分配；非保单事项使用业务事件编号。明细用于阶段性测算核对，实际发放以审定兑现单为准。</Typography.Paragraph>
        <Table size="small" rowKey="id" dataSource={rows} pagination={{ pageSize: 12, showSizeChanger: true }} scroll={{ x: 1200 }} columns={[
          { title: '人员 / 机构', render: (_, r) => <>{r.name}<div className="muted">{r.agentCode}</div></> }, { title: '所属机构', dataIndex: 'org' },
          { title: '事项 / 奖励项', dataIndex: 'item' }, { title: '业务单据 / 事件', dataIndex: 'businessNo' }, { title: '版本', render: (_, r) => `v${r.version}` },
          { title: '应计（元）', align: 'right', render: (_, r) => yuan(r.due) }, { title: '分摊已兑（元）', align: 'right', render: (_, r) => yuan(r.settled) },
          { title: '预提（元）', align: 'right', render: (_, r) => yuan(r.amount) }, { title: '来源', dataIndex: 'source' },
        ]} />
      </>}
    </Section>
    <Section title="财务与数据集市推送回执">
      <Table size="small" rowKey="target" pagination={false} dataSource={(['SAP', '财务数据集市'] as const).map(target => ({ target, log: lc.ifaces.find(i => i.docId === doc.id && i.system === target && ['月度预提', '临时预提', '预提明细'].includes(i.biz)) }))} columns={[
        { title: '目标系统', dataIndex: 'target' }, { title: '推送内容', render: (_, r) => r.target === 'SAP' ? '机构 / 渠道 / 科目汇总核算' : '批次、子方案、人事单明细与汇总' },
        { title: '状态', render: (_, r) => <Tag color={r.log?.status === '成功' ? 'green' : r.log?.status === '失败' ? 'red' : 'default'}>{r.log?.status ?? (doc.status === 'approved' ? '待推送' : '待审批')}</Tag> },
        { title: '回执', render: (_, r) => r.log?.receipt ?? '—' }, { title: '时间', render: (_, r) => r.log?.time ?? '—' },
        { title: '操作', render: (_, r) => pushable && r.log?.status !== '成功' && <Button size="small" onClick={() => act(c => retryAccrualTarget(c, doc.id, r.target), '该目标推送已处理，其他目标保持原回执')}>{r.log ? '仅重试此目标' : '推送'}</Button> },
      ]} />
    </Section>
  </>;
}
