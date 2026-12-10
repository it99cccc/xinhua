import sampleCsv from '../../assets/荣耀单件奖-手工兑现演示.csv?raw';
import { useMemo, useRef, useState } from 'react';
import { Alert, Button, Checkbox, Descriptions, Flex, Input, InputNumber, Modal, Select, Space, Steps, Table, Tag, Typography } from 'antd';
import type { SettleRow } from '@/types/lifecycle';
import { downloadCsv, inspectPaymentFile, paymentHeaders, policyBreakdown, summarizePayments, sumMoney } from '@/utils/policyPayments';
import type { ImportCheck } from '@/utils/settleView';
import { yuan } from '@/utils/lc';
import { Money, Section } from '@/components/lc';

const HEADERS = ['工号', '姓名', '机构', '奖励项', '保单号', '计入业绩', '原奖励', '调整金额', '应兑金额'];
export function PolicyTable({ rows, filename, pageSize = 10 }: { rows: SettleRow[]; filename: string; pageSize?: number }) {
  const [query, setQuery] = useState('');
  const [org, setOrg] = useState<string>();
  const [adjusted, setAdjusted] = useState(false);
  const all = useMemo(() => policyBreakdown(rows), [rows]);
  const orgs = useMemo(() => [...new Set(all.map(line => line.org))], [all]);
  const keyword = query.trim().toLocaleLowerCase();
  const lines = useMemo(() => all.filter(line =>
    (!keyword || [line.policyNo, line.name, line.agentCode].some(v => v?.toLocaleLowerCase().includes(keyword))) &&
    (!org || line.org === org) && (!adjusted || line.adjust !== 0)), [all, keyword, org, adjusted]);
  const filtering = !!(keyword || org || adjusted);
  const download = () => downloadCsv(filename, [HEADERS, ...lines.map(l =>
    [l.agentCode, l.name, l.org, l.rewardName ?? '', l.policyNo, l.measure, l.amount, l.adjust, l.net])]);
  return <>
    <Flex gap={8} wrap align="center" style={{ marginBottom: 8 }}>
      <Input allowClear aria-label="查找到单明细" placeholder="保单号、姓名或工号" style={{ width: 220 }} value={query} onChange={e => setQuery(e.target.value)} />
      <Select allowClear aria-label="到单明细机构" placeholder="全部机构" style={{ width: 150 }} value={org} onChange={setOrg} options={orgs.map(value => ({ value, label: value }))} />
      <Checkbox checked={adjusted} onChange={e => setAdjusted(e.target.checked)}>只看有调整</Checkbox>
      {filtering && <Typography.Text type="secondary">找到 {lines.length} 条 · 应兑 {yuan(sumMoney(lines.map(l => l.net)))} 元</Typography.Text>}
      <div style={{ flex: 1 }} /><Button size="small" disabled={!lines.length} onClick={download}>{filtering ? '导出筛选结果' : '导出到单明细'}</Button>
    </Flex>
    <Table size="small" rowKey="key" dataSource={lines} scroll={{ x: 930 }} pagination={{ pageSize, size: 'small', hideOnSinglePage: true, showSizeChanger: false, showTotal: (n) => `共 ${n.toLocaleString()} 条` }}
    locale={{ emptyText: filtering ? '没有符合条件的保单明细' : '暂无到单明细' }} columns={[
      { title: '姓名 / 工号', render: (_, r) => <>{r.name}<div className="muted">{r.agentCode}</div></> },
      { title: '机构', dataIndex: 'org', width: 100 },
      { title: '奖励项', dataIndex: 'rewardName' }, { title: '保单号', dataIndex: 'policyNo', width: 170 },
      { title: '计入业绩（元）', align: 'right', render: (_, r) => yuan(r.measure) },
      { title: '业绩占比', align: 'right', render: (_, r) => r.share == null ? '—' : (r.share * 100).toFixed(2) + '%' },
      { title: '原奖励（元）', align: 'right', render: (_, r) => yuan(r.amount) },
      { title: '调整（元）', align: 'right', render: (_, r) => r.adjust ? <Typography.Text type="warning">{r.adjust > 0 ? '+' : '−'}{yuan(Math.abs(r.adjust))}</Typography.Text> : '—' },
      { title: '应兑（元）', align: 'right', render: (_, r) => <Money v={r.net} strong /> },
    ]} /></>;
}

export function PolicyDetail({ rows, note, filename }: { rows: SettleRow[]; note?: string; filename: string }) {
  const count = useMemo(() => rows.reduce((n, r) => n + (r.policies?.length ?? 0), 0), [rows]);
  return <Section title={`到单明细（${count.toLocaleString()} 条）`}>
    {note && <Typography.Paragraph type="secondary">{note}</Typography.Paragraph>}
    <PolicyTable rows={rows} filename={filename} pageSize={8} />
  </Section>;
}

interface Picked { name: string; text: string }
/**
 * 兑现清单导入：准备清单（下载模板、填写核定合计）→ 选择文件并校验 → 确认导入。
 * check 由调用方提供时按单据做完整校验（工号、适用机构、保单是否已兑现、合计是否相符、预算占用）；未提供时只做文件格式校验。
 */
export function PolicyImport({ rewards, example, sampleFile, onCancel, onSave, template, check, onBudget }: {
  rewards: string[]; example?: boolean; sampleFile?: string; onCancel: () => void; onSave: (filename: string, text: string) => boolean;
  template?: () => (string | number)[][];
  check?: (text: string, control: { total?: number | null; people?: number | null }) => ImportCheck;
  /** 超预算占用时前往预算追加 */
  onBudget?: () => void;
}) {
  const [step, setStep] = useState(0);
  const [control, setControl] = useState<{ total?: number | null; people?: number | null }>({});
  const [file, setFile] = useState<Picked>();
  const [error, setError] = useState('');
  const version = useRef(0);
  const load = async (f?: File) => {
    const token = ++version.current;
    setFile(undefined); setError('');
    if (!f) return;
    try {
      if (!f.name.toLowerCase().endsWith('.csv') || f.size > 2_000_000) throw new Error('请选择 2 MB 以内的 UTF-8 CSV 文件');
      const text = await f.text();
      if (token !== version.current) return;
      setFile({ name: f.name, text }); setStep(1);
    } catch (e) { if (token === version.current) setError(e instanceof Error ? e.message : '文件读取失败'); }
  };
  const result = useMemo<ImportCheck | undefined>(() => {
    if (!file) return undefined;
    if (check) return check(file.text, control);
    const base = inspectPaymentFile(file.text, rewards);
    return { ...base, total: sumMoney(base.lines.map(l => l.amount)), people: new Set(base.lines.map(l => l.agentCode).filter(Boolean)).size, policies: base.lines.length };
  }, [file, control, check, rewards]);
  const errors = result?.issues.filter(i => i.level === 'error') ?? [];
  const warns = result?.issues.filter(i => i.level === 'warn') ?? [];
  const passed = !!result?.rows && !errors.length;
  const byPerson = useMemo(() => result?.rows ? summarizePayments(result.rows) : undefined, [result]);
  const footer = <Flex justify="space-between" align="center">
    <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>{step === 2 ? '确认后以本清单替换原明细，并清除原明细上的调整。' : '清单一行对应一位人员的一项奖励和一张保单。'}</Typography.Text>
    <Space>
      <Button onClick={onCancel}>取消</Button>
      {step > 0 && <Button onClick={() => setStep(step - 1)}>上一步</Button>}
      {step === 1 && <Button type="primary" disabled={!passed} onClick={() => setStep(2)}>下一步</Button>}
      {step === 2 && <Button type="primary" disabled={!passed} onClick={() => { if (file && onSave(file.name, file.text)) onCancel(); }}>确认导入</Button>}
    </Space>
  </Flex>;
  return <Modal title="导入兑现清单" open width={860} footer={footer} onCancel={onCancel} destroyOnHidden>
    <Steps size="small" current={step} style={{ margin: '4px 0 16px' }} items={[{ title: '准备清单' }, { title: '校验结果' }, { title: '确认导入' }]} />
    {step === 0 && <>
      <Descriptions size="small" column={1} style={{ marginBottom: 12 }} items={[
        { key: 't', label: '清单模板', children: <Space wrap>
          <Button size="small" onClick={() => downloadCsv('兑现清单模板.csv', template ? template() : [paymentHeaders])}>下载模板</Button>
          {sampleFile && <a href={import.meta.env.BASE_URL + 'samples/' + encodeURIComponent(sampleFile)} download={sampleFile}>下载演示清单</a>}
          {example && <a href={'data:text/csv;charset=utf-8,' + encodeURIComponent('\uFEFF' + sampleCsv.replace(/^\uFEFF/, ''))} download="荣耀单件奖-兑现清单样例.csv">下载样例清单</a>}
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>列：{paymentHeaders.join('、')}{template ? '；模板内附本方案的填写示例，请替换为核定数据' : ''}</Typography.Text>
        </Space> },
        { key: 'c', label: '核定合计', children: <Space wrap>
          <InputNumber aria-label="核定合计金额" style={{ width: 190 }} min={0} precision={2} placeholder="核定合计金额（元）" value={control.total} onChange={(v) => setControl((c) => ({ ...c, total: v }))} />
          <InputNumber aria-label="核定人数" style={{ width: 130 }} min={0} precision={0} placeholder="核定人数" value={control.people} onChange={(v) => setControl((c) => ({ ...c, people: v }))} />
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>选填。填写后与清单合计逐项核对，不一致不能导入</Typography.Text>
        </Space> },
        { key: 'f', label: '清单文件', children: <input aria-label="选择兑现清单 CSV 文件" type="file" accept=".csv,text/csv" onChange={e => void load(e.target.files?.[0])} /> },
      ]} />
      {error && <Alert type="error" showIcon title={error} />}
      <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 0 }}>选择文件后系统逐行校验：必填项与金额格式、奖励项是否属于本方案、工号是否在册、机构是否在方案适用范围、保单是否重复或已在其他兑现单兑现、合计是否与核定数一致、是否超出预算占用。</Typography.Paragraph>
    </>}
    {step === 1 && file && result && <>
      <Alert style={{ marginBottom: 12 }} showIcon type={errors.length ? 'error' : warns.length ? 'warning' : 'success'}
        title={errors.length ? `校验未通过：${errors.length} 项错误${warns.length ? `、${warns.length} 项提示` : ''}，请修正清单后重新选择文件` : warns.length ? `校验通过，另有 ${warns.length} 项提示请确认` : '校验通过'}
        description={`${file.name}：${result.policies.toLocaleString()} 条明细，${result.people.toLocaleString()} 人，奖励金额合计 ${yuan(result.total)} 元${control.total != null ? `（核定合计 ${yuan(control.total)} 元）` : ''}`}
        action={<Space orientation="vertical" size={4}>
          {result.over && onBudget && <Button size="small" onClick={onBudget}>前往预算追加</Button>}
          {!!result.issues.length && <Button size="small" onClick={() => downloadCsv('兑现清单校验结果.csv', [['行号', '级别', '问题类型', '说明'], ...result.issues.map(i => [i.line || '合计', i.level === 'error' ? '错误' : '提示', i.kind, i.text])])}>导出校验结果</Button>}
        </Space>} />
      <Table size="small" rowKey={(i) => `${i.line}-${i.kind}-${i.text}`} dataSource={result.issues} pagination={{ pageSize: 6, size: 'small', hideOnSinglePage: true }} locale={{ emptyText: '没有发现问题' }}
        columns={[
          { title: '行号', width: 70, render: (_, i) => i.line ? `第 ${i.line} 行` : '合计' },
          { title: '级别', width: 70, render: (_, i) => <Tag color={i.level === 'error' ? 'error' : 'warning'} style={{ marginInlineEnd: 0 }}>{i.level === 'error' ? '错误' : '提示'}</Tag> },
          { title: '问题类型', width: 120, dataIndex: 'kind' },
          { title: '说明', dataIndex: 'text' },
        ]} />
    </>}
    {step === 2 && file && result?.rows && byPerson && <>
      <Descriptions size="small" column={4} style={{ marginBottom: 8 }} items={[
        { key: 'f', label: '清单文件', span: 2, children: file.name },
        { key: 'p', label: '人数', children: `${byPerson.people.toLocaleString()} 人` },
        { key: 'n', label: '保单明细', children: `${result.policies.toLocaleString()} 条` },
        { key: 'a', label: '奖励金额合计', span: 2, children: <b>{yuan(result.total)} 元</b> },
        { key: 'o', label: '涉及机构', span: 2, children: `${byPerson.orgRows.length} 个` },
      ]} />
      <Table size="small" rowKey="org" dataSource={byPerson.orgRows} pagination={{ pageSize: 6, size: 'small', hideOnSinglePage: true }}
        columns={[{ title: '机构', dataIndex: 'org' }, { title: '人数', dataIndex: 'people', align: 'right' }, { title: '奖励金额（元）', align: 'right', render: (_, r) => <Money v={r.amount} /> }]} />
      {result.over && <Alert style={{ marginTop: 12 }} type="warning" showIcon title={`导入后本次应兑将超出预算占用 ${yuan(result.over.lack)} 元，须先办理预算追加后方可提交审批`} />}
    </>}
  </Modal>;
}
