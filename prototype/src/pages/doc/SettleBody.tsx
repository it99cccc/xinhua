/**
 * 兑现单正文：兑现概况、清单生成说明、兑现清单（人员明细 / 到单明细 / 机构汇总）、调整记录、
 * 计算数据留存、发放信息与追回记录；清单的逐行调整与导入在本页办理。
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Checkbox, Descriptions, Drawer, Flex, Form, Input, InputNumber, Modal, Select, Space, Table, Tabs, Tag, Typography } from 'antd';
import type { Doc } from '@/types/lifecycle';
import { useLC, useAct } from '@/store/lifecycle';
import { useStore } from '@/store';
import { DocLink, DocStatusTag, Kpi, Money, SchemeLink, Section } from '@/components/lc';
import { holdSettle, importSettle, importSettleDetails } from '@/utils/engine';
import { SETTLE_CYCLE_NAME, addDays, outputMeta, periodsOf, settleCycle, settleNet, settlePay, versionAt, wan, yuan } from '@/utils/lc';
import { downloadCsv, policyBreakdown, sumMoney } from '@/utils/policyPayments';
import { PERSON_SLICE_HEAD, POLICY_MODE_TEXT, adjustRecords, adjustRow, batchState, checkImport, clawProgress, clawsOf, importTemplate, methodOf, payWay, perfSlice, personSlice, policyMode, rosterOf, sliceTime, withPolicies, type ViewRow } from '@/utils/settleView';
import { BATCH_COLOR } from '@/components/settle/BatchDrawer';
import { PolicyImport, PolicyTable } from './PolicyDetail';

export default function SettleBody({ doc, onRegen }: { doc: Doc; onRegen: () => void }) {
  const nav = useNavigate();
  const { lc, user, today } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const [adjForm] = Form.useForm(); const [sumForm] = Form.useForm();
  const [adjTarget, setAdjTarget] = useState<ViewRow | null>(null);
  const [wizard, setWizard] = useState(false);
  const [sumOpen, setSumOpen] = useState(false);
  const [q, setQ] = useState(''); const [org, setOrg] = useState<string>(); const [adjOnly, setAdjOnly] = useState(false);
  const [slice, setSlice] = useState<'person' | 'perf' | null>(null);
  const delta: number | null | undefined = Form.useWatch('delta', adjForm);

  const p = doc.payload;
  const s = schemes.find((x) => x.id === doc.schemeIds[0]);
  const rt = lc.runtimes.find((r) => r.schemeId === doc.schemeIds[0]);
  const editable = doc.status === 'draft' && doc.createdBy === user.id;
  const imported = p.source === 'import';
  const manual = rt?.kind === 'ledger';
  const waiting = manual && !imported;
  const channelText = payWay(s, doc);
  const isOrg = s?.participants.objectType === 'org';
  const mode = policyMode(s);
  const roster = useMemo(() => rosterOf(lc, doc, s), [lc, doc, s]);
  const rows = useMemo(() => withPolicies(roster.rows, doc, s), [roster, doc, s]);
  const policyCount = useMemo(() => rows.reduce((n, r) => n + (r.policies?.length ?? 0), 0), [rows]);
  const records = useMemo(() => adjustRecords(doc), [doc]);
  const claws = clawsOf(lc, doc.id);
  const net = settleNet(doc);
  const adj = sumMoney((p.rows ?? []).map((r) => r.adjust));
  const paid = !!rt?.settledPeriods.includes(p.period!) && doc.status === 'approved' && p.pay !== 'pending';
  const before = (rt?.settled ?? 0) - (paid ? net : 0);
  const hold = s ? holdSettle(lc, s.id, doc.id) : 0;
  const over = doc.status === 'draft' && rt && !rt.settledPeriods.includes(p.period!) && rt.settled + hold + net > rt.occupied;
  const offs = p.offsets ?? []; const pay = settlePay(doc);
  const sc = p.scale;
  const needVer = rt && s ? versionAt(rt, p.periodEnd ?? today)?.version ?? s.version : undefined;
  const batch = lc.batches.find((b) => b.id === p.batchId);
  const iface = batch ? lc.ifaces.find((f) => f.id === batch.ifaceId) : undefined;
  const meta = s ? outputMeta(s) : undefined;
  const orgs = useMemo(() => [...new Set(rows.map((r) => r.org))], [rows]);
  const shown = useMemo(() => {
    const k = q.trim();
    return rows.filter((r) => (!k || r.name.includes(k) || r.agentCode.includes(k.toUpperCase()) || r.team.includes(k)) && (!org || r.org === org) && (!adjOnly || r.adjust))
      .sort((a, b) => (b.adjust ? 1 : 0) - (a.adjust ? 1 : 0) || b.amount + b.adjust - (a.amount + a.adjust));
  }, [rows, q, org, adjOnly]);
  const orgRows = (p.orgRows ?? []).map((o) => ({ ...o, base: o.amount, adjust: sumMoney(rows.filter((r) => r.org === o.org).map((r) => r.adjust)) }));
  const personRows = useMemo(() => personSlice(rows, doc), [rows, doc]);
  const perf = useMemo(() => perfSlice(rows, doc, s, meta?.label), [rows, doc, s, meta]);
  const snapAt = sliceTime(doc);
  const listFile = doc.attachments.filter((a) => a.kind === '兑现清单').at(-1);
  const unitName = isOrg ? '个单位' : '人';
  const spanStart = useMemo(() => {
    if (!s || !rt) return s?.basic.periodStart;
    const all = periodsOf(s, rt); const i = all.findIndex((x) => x.label === p.period);
    return i > 0 ? addDays(all[i - 1].end, 1) : s.basic.periodStart;
  }, [s, rt, p.period]);

  const openAdjust = (r: ViewRow) => { adjForm.resetFields(); adjForm.setFieldsValue({ delta: r.adjust || undefined, reason: r.reason }); setAdjTarget(r); };
  const saveAdjust = async () => {
    const v = await adjForm.validateFields();
    if (act((c) => { adjustRow(c, doc.id, adjTarget!, v.delta, v.reason); return true; }, v.delta ? '调整已登记' : '调整已撤销')) setAdjTarget(null);
  };
  const exportPeople = () => downloadCsv(`${doc.no}-${isOrg ? '对象明细' : '人员明细'}.csv`, [
    isOrg ? ['机构', '营业部', '计算金额', '调整金额', '应兑金额', '调整原因'] : ['工号', '姓名', '机构', '营业部', '业绩', '单位', '档位', '计算金额', '调整金额', '应兑金额', '调整原因'],
    ...shown.map((r) => (isOrg ? [r.org, r.team, r.amount, r.adjust, sumMoney([r.amount, r.adjust]), r.reason ?? ''] : [r.agentCode, r.name, r.org, r.team, r.measure, r.measureUnit, r.tier, r.amount, r.adjust, sumMoney([r.amount, r.adjust]), r.reason ?? ''])),
  ]);

  const toolbar = (extra: React.ReactNode) => (
    <Flex gap={8} wrap align="center" style={{ marginBottom: 8 }}>
      <Input.Search aria-label="查找明细" allowClear placeholder={isOrg ? '营业部' : '姓名、工号或营业部'} style={{ width: 220 }} onSearch={setQ} onChange={(e) => !e.target.value && setQ('')} />
      <Select aria-label="机构" allowClear placeholder="全部机构" style={{ width: 150 }} value={org} onChange={setOrg} options={orgs.map((o) => ({ value: o, label: o }))} />
      <Checkbox checked={adjOnly} onChange={(e) => setAdjOnly(e.target.checked)}>只看有调整</Checkbox>
      <div style={{ flex: 1 }} />
      {extra}
    </Flex>
  );

  const peopleTab = (
    <>
      {toolbar(<Button size="small" disabled={!shown.length} onClick={exportPeople}>导出{q.trim() || org || adjOnly ? '筛选结果' : isOrg ? '对象明细' : '人员明细'}</Button>)}
      <Table size="small" rowKey="id" dataSource={shown} scroll={{ x: 900 }} pagination={{ pageSize: 10, size: 'small', hideOnSinglePage: true, showSizeChanger: false, showTotal: (n) => `共 ${n.toLocaleString()} ${isOrg ? '个' : '人'}` }}
        locale={{ emptyText: waiting ? '尚未导入兑现清单' : roster.residual ? '已登记清单合计，无逐人明细' : '没有符合条件的明细' }}
        expandable={policyCount ? { rowExpandable: (r) => !!r.policies?.length, expandedRowRender: (r) => <Table size="small" rowKey="key" dataSource={policyBreakdown([r])} pagination={false}
          columns={[{ title: '保单号', dataIndex: 'policyNo' }, { title: '奖励项', dataIndex: 'rewardName' }, { title: '计入业绩（元）', align: 'right', render: (_v, l) => yuan(l.measure) }, { title: '业绩占比', align: 'right', render: (_v, l) => (l.share == null ? '—' : `${(l.share * 100).toFixed(2)}%`) }, { title: '原奖励（元）', align: 'right', render: (_v, l) => yuan(l.amount) }, { title: '调整（元）', align: 'right', render: (_v, l) => (l.adjust ? yuan(l.adjust) : '—') }, { title: '应兑（元）', align: 'right', render: (_v, l) => <Money v={l.net} strong /> }]} /> } : undefined}
        columns={[
          ...(isOrg ? [{ title: '机构', dataIndex: 'org', width: 110 }, { title: '营业部', dataIndex: 'team' }]
            : [{ title: '工号', dataIndex: 'agentCode', width: 105 }, { title: '姓名', dataIndex: 'name', width: 80 }, { title: '机构', dataIndex: 'org', width: 100 }, { title: '营业部', dataIndex: 'team', width: 120 }]),
          ...(imported ? [{ title: '奖励项', dataIndex: 'rewardName' }] : []),
          { title: imported ? '计入业绩' : rows[0] && meta && rows[0].measureUnit !== meta.unit ? '计奖数量' : meta?.label ?? '业绩', align: 'right' as const, render: (_v: unknown, r: ViewRow) => `${r.measure.toLocaleString()} ${r.measureUnit}` },
          ...(imported ? [] : [{ title: '档位', dataIndex: 'tier', width: 76 }]),
          ...(sc ? [{ title: '原应兑', align: 'right' as const, render: (_v: unknown, r: ViewRow) => <Money v={r.raw ?? r.amount} /> }, { title: '折算系数', align: 'right' as const, render: (_v: unknown, r: ViewRow) => `${((r.factor ?? 1) * 100).toFixed(2)}%` }] : []),
          { title: sc ? '折后应兑' : imported ? '清单金额' : '计算金额', align: 'right' as const, render: (_v: unknown, r: ViewRow) => <Money v={r.amount} /> },
          { title: '调整', align: 'right' as const, render: (_v: unknown, r: ViewRow) => (r.adjust ? <Typography.Text type="warning" title={r.reason}>{r.adjust > 0 ? '+' : '−'}{yuan(Math.abs(r.adjust))}</Typography.Text> : '—') },
          { title: '应兑', align: 'right' as const, render: (_v: unknown, r: ViewRow) => <Money v={sumMoney([r.amount, r.adjust])} strong /> },
          ...(editable ? [{ title: '操作', width: 64, render: (_v: unknown, r: ViewRow) => <a onClick={() => openAdjust(r)}>调整</a> }] : []),
        ]} />
      {roster.residual && <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '8px 0 0' }}>另有 {roster.residual.people.toLocaleString()} {unitName}、{yuan(roster.residual.amount)} 元只登记了合计，未逐{isOrg ? '项' : '人'}列示。</Typography.Paragraph>}
    </>
  );
  const policyTab = (
    <>
      <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 8 }}>{imported ? '每行对应导入清单中的一位人员、一项奖励和一张保单。人员金额调整后按各保单“计入业绩”占比分摊到单。' : POLICY_MODE_TEXT[mode]}</Typography.Paragraph>
      <PolicyTable rows={rows} filename={`${doc.no}-到单明细.csv`} />
    </>
  );
  const orgTab = (
    <Table size="small" rowKey="org" dataSource={orgRows} pagination={{ pageSize: 15, size: 'small', hideOnSinglePage: true }} locale={{ emptyText: waiting ? '尚未导入兑现清单' : '暂无数据' }}
      columns={[{ title: '机构', dataIndex: 'org' }, { title: isOrg ? '单位数' : '人数', dataIndex: 'people', align: 'right' }, { title: imported ? '清单金额（元）' : '计算金额（元）', align: 'right', render: (_v, r) => <Money v={r.base} /> }, { title: '调整（元）', align: 'right', render: (_v, r) => (r.adjust ? <Typography.Text type="warning">{r.adjust > 0 ? '+' : '−'}{yuan(Math.abs(r.adjust))}</Typography.Text> : '—') }, { title: '应兑（元）', align: 'right', render: (_v, r) => <Money v={sumMoney([r.base, r.adjust])} strong /> }, { title: '占比', align: 'right', width: 80, render: (_v, r) => (net ? `${((sumMoney([r.base, r.adjust]) / net) * 100).toFixed(1)}%` : '—') }]}
      summary={() => (orgRows.length ? <Table.Summary.Row><Table.Summary.Cell index={0}>合计</Table.Summary.Cell><Table.Summary.Cell index={1} align="right">{(p.people ?? 0).toLocaleString()}</Table.Summary.Cell><Table.Summary.Cell index={2} align="right"><Money v={sumMoney(orgRows.map((o) => o.base))} /></Table.Summary.Cell><Table.Summary.Cell index={3} align="right">{adj ? yuan(adj) : '—'}</Table.Summary.Cell><Table.Summary.Cell index={4} align="right"><Money v={net} strong /></Table.Summary.Cell><Table.Summary.Cell index={5} /></Table.Summary.Row> : null)} />
  );

  return (
    <>
      {over && <Alert style={{ marginBottom: 12 }} type="error" showIcon title="本次应兑金额超出预算占用，不能提交" description={`已兑现 ${yuan(before)} 元${hold ? `，其他在办兑现 ${yuan(hold)} 元` : ''}，本次应兑 ${yuan(net)} 元，累计 ${yuan(before + hold + net)} 元，预算占用 ${yuan(rt!.occupied)} 元，超出 ${yuan(before + hold + net - rt!.occupied)} 元。无预算占用不得兑现：请先办理预算追加，追加通过后回到本单提交；或核减本次应兑金额。`} action={<Button size="small" onClick={() => nav(`/archive/${s?.id}?tab=budget`)}>前往预算追加</Button>} />}
      {needVer != null && p.version !== needVer && doc.status === 'draft' && <Alert style={{ marginBottom: 12 }} type="error" showIcon title={`兑现单按 v${p.version} 计算，该统计期适用的方案版本为 v${needVer}，须重新生成后再提交。`} action={editable && <Button size="small" type="primary" onClick={onRegen}>按当前版本重新生成</Button>} />}
      {sc && <Alert style={{ marginBottom: 12 }} type="warning" showIcon title={`本期原应兑 ${yuan(sc.raw)} 元，超出可兑预算 ${yuan(sc.room)} 元，已按方案配置“${sc.mode === 'prorate' ? '同比例折算' : '额满即止'}”压降`} description={`折算系数 ${(sc.factor * 100).toFixed(2)}%，折后应兑 ${yuan(sc.room)} 元，压降 ${yuan(sc.cut)} 元不再补发。如需按原应兑足额兑现，请先办理预算追加，再“按当前版本重新生成”。`} />}
      {waiting && doc.status === 'draft' && <Alert style={{ marginBottom: 12 }} type="info" showIcon title="本方案按台账登记立项，采用手工兑现：请导入线下核定的兑现清单" description={mode === 'none' ? '清单按实际发生金额登记合计与数量。' : '业务推动类方案的兑现清单须到保单：每行为人员、奖励项、保单号、计入业绩与奖励金额。导入时系统逐行校验。'} action={editable && <Button size="small" type="primary" onClick={() => (mode === 'none' ? (sumForm.resetFields(), setSumOpen(true)) : setWizard(true))}>导入兑现清单</Button>} />}
      {doc.status === 'approved' && p.pay === 'pending' && <Alert style={{ marginBottom: 12 }} type="info" showIcon title="兑现单已审定，待财务审核岗推送发放批次" description="由本机构财务审核岗在“兑现中心—发放批次”合批推送佣金系统，推送后完成兑现核销并计入方案已兑现金额。本单金额已纳入在办扣减，不可重复兑现。" action={<Button size="small" onClick={() => nav('/settlement?tab=batch')}>查看发放批次</Button>} />}

      <Section title="兑现概况" extra={editable && !waiting && <Space wrap>
        {mode !== 'none' && <Button size="small" onClick={() => setWizard(true)}>{imported ? '重新导入清单' : '改为导入清单'}</Button>}
        {(mode === 'none' && (manual || imported)) && <Button size="small" onClick={() => { sumForm.resetFields(); setSumOpen(true); }}>登记清单合计</Button>}
      </Space>}>
        <div className="kpi-grid">
          <Kpi label={imported ? '清单核定金额' : waiting ? '清单金额' : '系统计算金额'} value={waiting ? '—' : yuan(sumMoney([net, -adj]))} unit={waiting ? undefined : '元'}
            hint={imported ? `清单：${p.importNote ?? '—'}` : waiting ? '待导入兑现清单' : sc ? `原应兑 ${yuan(sc.raw)}，折算系数 ${(sc.factor * 100).toFixed(2)}%` : `按 v${p.version} 规则计算`} />
          <Kpi label="逐行调整" value={`${adj >= 0 ? '+' : '−'}${yuan(Math.abs(adj))}`} unit="元" hint={`${records.length} 笔，均已登记原因`} color={adj ? '#d97706' : undefined} />
          <Kpi label="本次应兑" value={yuan(net)} unit="元" hint={offs.length ? `抵扣追回 ${yuan(sumMoney([net, -pay]))}，实发 ${yuan(pay)}` : `${(p.people ?? 0).toLocaleString()} ${unitName}`} color="#1d4ed8" />
          <Kpi label={paid ? '预算占用 / 累计已兑现' : '预算占用 / 已兑现'} value={`${wan(rt?.occupied)} / ${wan(paid ? rt?.settled : before)}`} hint={paid ? `本单已核销${rt?.clawed ? `；方案累计追回 ${wan(rt.clawed)}，已兑现为净额` : ''}` : `兑现后剩余占用 ${wan((rt?.occupied ?? 0) - before - net)}${hold ? `（另有在办兑现 ${wan(hold)}）` : ''}`} color={over ? '#dc2626' : undefined} />
          <Kpi label="已预提未兑" value={wan(rt?.accrued)} hint="兑现时自动核销预提" />
        </div>
        <Descriptions size="small" column={3} items={[
          { key: 's', label: '方案', children: <SchemeLink s={s} tab="settle" /> },
          { key: 'p', label: '期次', children: `${p.period}${p.final ? '（末期，兑现后结清并释放结余）' : ''}` },
          { key: 'm', label: '兑现方式', children: <Space size={4}><Tag color={methodOf(rt, doc) === '自动兑现' ? 'blue' : 'purple'} style={{ marginInlineEnd: 0 }}>{methodOf(rt, doc)}</Tag><span className="muted">{manual ? '台账登记方案，导入兑现清单' : imported ? '规则配置方案，本期改为导入清单' : '规则配置方案，系统按规则生成清单'}</span></Space> },
          { key: 'c', label: '发放方式', children: channelText },
          { key: 'v', label: '适用版本', children: `v${p.version}（按统计期止日 ${p.periodEnd ?? '—'} 所处版本）` },
          { key: 'pay', label: '发放状态', children: p.pay === 'pushed' ? <Tag color="success">已推送佣金系统{batch ? `（${batch.no}）` : ''}</Tag> : p.pay === 'pending' ? <Tag color="warning">已审定，待财务审核岗推送</Tag> : doc.status === 'approved' ? <Tag color="success">{channelText.includes('预算划拨') ? '已按预算划拨办理' : channelText.includes('费用报销') ? '已按费用报销结算' : '已办结'}</Tag> : <Tag>未发放</Tag> },
          ...(offs.length ? [{ key: 'off', label: '下期抵扣', span: 3, children: <span>{offs.map((o, i) => <span key={o.docId}>{i ? '；' : ''}追回单 <DocLink doc={lc.docs.find((d) => d.id === o.docId)} /> 抵扣 {yuan(o.amount)} 元</span>)}；本期实发 {yuan(pay)} 元（预算核销仍按应兑 {yuan(net)} 元）</span> }] : []),
        ]} />
      </Section>

      <Section title="清单生成说明">
        <Descriptions size="small" column={2} items={[
          { key: 'how', label: '生成方式', children: imported ? '导入线下核定的兑现清单' : waiting ? '待导入兑现清单' : `系统按方案规则计算（${s ? SETTLE_CYCLE_NAME[settleCycle(s)] : ''}）` },
          { key: 'ver', label: '方案版本', children: <span>v{p.version}　<a onClick={() => nav(`/archive/${s?.id}?tab=rules`)}>查看方案规则</a></span> },
          { key: 'span', label: '统计期', children: `${p.period}：${spanStart ?? '—'} 至 ${p.periodEnd ?? '—'}` },
          { key: 'at', label: imported ? '导入时间' : '生成时间', children: waiting ? '—' : `${snapAt}${listFile ? `　${listFile.by}` : ''}` },
          ...(manual ? [{ key: 'rule', label: '规则说明', span: 2, children: rt?.ledger?.rule ?? rt?.ledger?.item ?? '—' }]
            : [{ key: 'rule', label: '规则摘要', span: 2, children: `奖励项：${s?.rewards.map((r) => r.name).join('、') || '—'}；统计指标：${meta?.label ?? '—'}；预算超出时：${({ prorate: '同比例折算', truncate: '额满即止' } as Record<string, string>)[s?.settlement.schemeCap.overflow ?? ''] ?? '不自动折算，须先办理预算追加'}` }]),
          ...(imported ? [{ key: 'file', label: '清单文件', span: 2, children: `${p.importNote ?? '—'}（已随单据归档）` }] : []),
          { key: 'grain', label: '清单颗粒度', span: 2, children: waiting && mode !== 'none' ? '业务推动类方案的导入清单到人、到保单：每行对应一位人员的一项奖励和一张保单。' : isOrg ? '奖励对象为机构，清单到机构与营业部。' : imported && policyCount ? '清单到人、到保单：每行对应一位人员的一项奖励和一张保单。' : POLICY_MODE_TEXT[mode] },
          { key: 'size', label: '清单规模', span: 2, children: waiting ? '—' : `${(p.people ?? 0).toLocaleString()} ${unitName}${policyCount ? `，${policyCount.toLocaleString()} 张保单` : ''}，${(p.orgRows ?? []).length} 个机构，应兑合计 ${yuan(net)} 元` },
        ]} />
      </Section>

      <Section title="兑现清单">
        <Tabs size="small" items={[
          { key: 'people', label: `${isOrg ? '对象明细' : '人员明细'}（${(p.people ?? 0).toLocaleString()}）`, children: peopleTab },
          ...(mode !== 'none' || policyCount ? [{ key: 'policy', label: `到单明细（${policyCount.toLocaleString()}）`, children: policyTab }] : []),
          { key: 'org', label: `机构汇总（${(p.orgRows ?? []).length}）`, children: orgTab },
        ]} />
      </Section>

      {(records.length > 0 || editable) && <Section title={`调整记录（${records.length}）`} extra={records.length > 0 && <Button size="small" onClick={() => downloadCsv(`${doc.no}-调整记录.csv`, [['工号', '姓名', '机构', '原值', '调整额', '调整后', '调整原因', '调整人', '调整时间'], ...records.map((r) => [r.row.agentCode, r.row.name, r.row.org, r.before, r.delta, r.after, r.reason, r.by, r.at])])}>导出调整记录</Button>}>
        <Table size="small" rowKey={(r) => r.row.id} dataSource={records} pagination={false} locale={{ emptyText: '清单未做调整。需要增减个别明细时，在“人员明细”中点击“调整”，并登记调整原因。' }}
          columns={[
            ...(isOrg ? [{ title: '机构 / 营业部', render: (_v: unknown, r: typeof records[number]) => `${r.row.org}　${r.row.team}` }] : [{ title: '工号', width: 105, render: (_v: unknown, r: typeof records[number]) => r.row.agentCode }, { title: '姓名', width: 80, render: (_v: unknown, r: typeof records[number]) => r.row.name }, { title: '机构', width: 100, render: (_v: unknown, r: typeof records[number]) => r.row.org }]),
            { title: '原值（元）', align: 'right' as const, width: 110, render: (_v: unknown, r: typeof records[number]) => <Money v={r.before} /> },
            { title: '调整额（元）', align: 'right' as const, width: 110, render: (_v: unknown, r: typeof records[number]) => <Typography.Text type="warning">{r.delta > 0 ? '+' : '−'}{yuan(Math.abs(r.delta))}</Typography.Text> },
            { title: '调整后（元）', align: 'right' as const, width: 110, render: (_v: unknown, r: typeof records[number]) => <Money v={r.after} strong /> },
            { title: '调整原因', render: (_v: unknown, r: typeof records[number]) => r.reason },
            { title: '调整人', width: 190, render: (_v: unknown, r: typeof records[number]) => r.by },
            { title: '调整时间', width: 140, render: (_v: unknown, r: typeof records[number]) => r.at },
            ...(editable ? [{ title: '操作', width: 64, render: (_v: unknown, r: typeof records[number]) => <a onClick={() => openAdjust(rows.find((x) => x.id === r.row.id) ?? r.row)}>修改</a> }] : []),
          ]} />
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '8px 0 0' }}>调整记录随兑现单一并提交，各审批环节均可在本页查看；每次调整同时记入办理记录，提交后不可修改。</Typography.Paragraph>
      </Section>}

      {!waiting && (p.rows ?? []).length > 0 && <Section title="计算数据留存">
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 8 }}>{imported ? '导入清单时，清单文件与清单涉及的人员、保单数据按当时的状态留存，随本单保存，供核对。' : '生成兑现清单时，本次计算所用的人员数据和业绩数据按当时的状态留存，随本单保存，供核对计算结果；之后源数据变化不影响留存内容。'}</Typography.Paragraph>
        <Table size="small" rowKey="key" pagination={false} dataSource={[
          { key: 'person' as const, name: isOrg ? '机构数据' : '人员数据', content: isOrg ? '机构、营业部归属关系' : '在职状态、职级、入司日期、机构与营业部归属', count: `${personRows.length.toLocaleString()} 条` },
          { key: 'perf' as const, name: '业绩数据', content: policyCount ? '计入本方案的保单明细（险种、承保日期、缴费年期、计入业绩、保单状态）' : `逐${isOrg ? '单位' : '人'}的统计指标值（${meta?.label ?? '统计指标'}）`, count: `${perf.body.length.toLocaleString()} 条` },
        ]} columns={[
          { title: '留存数据', dataIndex: 'name', width: 110 }, { title: '内容', dataIndex: 'content' }, { title: '记录数', dataIndex: 'count', width: 110, align: 'right' }, { title: '留存时点', width: 150, render: () => snapAt },
          { title: '操作', width: 150, render: (_v, r) => <Space><a onClick={() => setSlice(r.key)}>查看</a><a onClick={() => (r.key === 'person' ? downloadCsv(`${doc.no}-人员数据留存.csv`, [PERSON_SLICE_HEAD, ...personRows]) : downloadCsv(`${doc.no}-业绩数据留存.csv`, [perf.head, ...perf.body]))}>导出 CSV</a></Space> },
        ]} />
      </Section>}

      {doc.status === 'approved' && <Section title="发放信息">
        <Descriptions size="small" column={3} items={[
          { key: 'way', label: '发放通道', children: channelText },
          { key: 'batch', label: '发放批次', children: batch ? <a onClick={() => nav(`/settlement?tab=batch&batch=${batch.id}`)}>{batch.no}</a> : p.pay === 'pending' ? '待合批推送' : '不进入发放批次' },
          { key: 'amt', label: '本单实发', children: `${yuan(pay)} 元` },
          ...(batch ? [
            { key: 'push', label: '推送', children: `${batch.by}　${batch.time}` },
            { key: 'st', label: '回执状态', children: <Tag color={BATCH_COLOR[batchState(lc, batch)]} style={{ marginInlineEnd: 0 }}>{batchState(lc, batch)}</Tag> },
            { key: 'sum', label: '批次合计', children: `${batch.docIds.length} 张单据，${batch.people.toLocaleString()} 人，${yuan(batch.amount)} 元` },
            { key: 'rc', label: '回执信息', span: 3, children: iface?.receipt ?? '佣金系统尚未回写接收状态' },
          ] : []),
        ]} />
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '8px 0 0' }}>{p.pay === 'none' ? '本单审批通过即完成兑现核销，不向佣金系统推送。' : '同一人当月多个方案的奖励在发放批次内合并为一笔推送佣金系统，推送金额为按人合计；方案、人员、保单明细留存本系统，可从批次明细穿透到本单。'}</Typography.Paragraph>
      </Section>}

      {claws.length > 0 && <Section title={`追回冲销记录（${claws.length}）`}>
        <Table size="small" rowKey="id" dataSource={claws} pagination={false}
          columns={[
            { title: '追回单', width: 150, render: (_v, d) => <DocLink doc={d} /> },
            { title: '追回方式', width: 100, render: (_v, d) => d.payload.method },
            { title: '人员 / 保单', render: (_v, d) => (d.payload.clawRows ?? []).map((r) => `${r.name}${r.policyNo ? `（${r.policyNo}）` : ''}`).join('、') },
            { title: '追回金额（元）', width: 130, align: 'right', render: (_v, d) => <Money v={d.amount} strong /> },
            { title: '审批', width: 90, render: (_v, d) => <DocStatusTag status={d.status} /> },
            { title: '处理进度', width: 200, render: (_v, d) => { const g = clawProgress(lc, d); return <Tag color={g.color} style={{ marginInlineEnd: 0 }}>{g.text}</Tag>; } },
          ]} />
      </Section>}

      {p.evalSummary && <Section title="本期效益速览"><Flex gap={12} wrap>{p.evalSummary.map((e) => <div key={e.label} style={{ flex: 1, minWidth: 160 }}><div className="muted">{e.label}</div><div style={{ fontSize: 18, fontWeight: 600 }}>{e.value}</div></div>)}</Flex></Section>}

      <Modal title={`调整：${adjTarget ? (isOrg ? `${adjTarget.org} ${adjTarget.team}` : `${adjTarget.name}（${adjTarget.agentCode}）`) : ''}`} open={!!adjTarget} okText="确定" cancelText="取消" onCancel={() => setAdjTarget(null)} onOk={saveAdjust} destroyOnHidden>
        <Form form={adjForm} layout="vertical">
          <Descriptions size="small" column={2} style={{ marginBottom: 12 }} items={[
            { key: 'a', label: imported ? '清单金额' : '计算金额', children: `${yuan(adjTarget?.amount)} 元` },
            { key: 'b', label: '调整后应兑', children: <b>{yuan(sumMoney([adjTarget?.amount ?? 0, delta ?? 0]))} 元</b> },
          ]} />
          <Form.Item name="delta" label="调整金额（元，调减填负数，填 0 撤销调整）" rules={[{ required: true, message: '请填写调整金额' }]}><InputNumber style={{ width: '100%' }} precision={2} min={-(adjTarget?.amount ?? 0)} /></Form.Item>
          <Form.Item name="reason" label="调整原因" rules={[{ required: true, whitespace: true, message: '请填写调整原因' }]}><Input.TextArea rows={2} maxLength={200} showCount /></Form.Item>
        </Form>
        {!!adjTarget?.policies?.length && <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 0 }}>该人员有 {adjTarget.policies.length} 张计入保单，调整后的金额按各保单“计入业绩”占比重新分摊，尾差计入业绩最大的保单。</Typography.Paragraph>}
      </Modal>

      {wizard && s && <PolicyImport sampleFile={s.id === 'S-HB-55' ? '产说会签单奖-手工兑现样例.csv' : undefined} rewards={s.rewards.map((r) => r.name)} onCancel={() => setWizard(false)}
        template={() => importTemplate(doc, s)} check={(text, control) => checkImport(lc, schemes, doc, text, control)} onBudget={() => nav(`/archive/${s.id}?tab=budget`)}
        onSave={(name, text) => !!act((c) => { importSettleDetails(c, doc.id, name, text); return true; }, '兑现清单已导入')} />}

      <Modal title="登记兑现清单合计" open={sumOpen} okText="保存" cancelText="取消" onCancel={() => setSumOpen(false)}
        onOk={async () => { const v = await sumForm.validateFields(); if (act((c) => { importSettle(c, doc.id, v.file, v.total ?? null, v.people ?? null); return true; }, '兑现清单已登记')) setSumOpen(false); }}>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5 }}>按实际发生金额登记核定清单的文件名称、合计金额与数量。</Typography.Paragraph>
        {((p.rows ?? []).length > 0 || imported) && <Alert style={{ marginBottom: 12 }} type="warning" showIcon title={`保存后将覆盖现有${imported ? '清单登记' : '清单明细'}${records.length ? `及 ${records.length} 笔调整` : ''}。`} />}
        <Form form={sumForm} layout="vertical">
          <Form.Item name="file" label="清单文件名称" rules={[{ required: true, whitespace: true, message: '请填写清单文件名称' }]}><Input placeholder="如：12月客户答谢会结算清单.xlsx" /></Form.Item>
          <Flex gap={16}>
            <Form.Item name="total" label="清单合计金额（元）" style={{ flex: 1 }} rules={[{ required: true, message: '请填写合计金额' }]}><InputNumber style={{ width: '100%' }} min={0} precision={2} /></Form.Item>
            <Form.Item name="people" label="人数 / 数量" style={{ flex: 1 }}><InputNumber style={{ width: '100%' }} min={0} /></Form.Item>
          </Flex>
        </Form>
      </Modal>

      <Drawer title={slice === 'person' ? `${isOrg ? '机构' : '人员'}数据留存` : '业绩数据留存'} open={!!slice} onClose={() => setSlice(null)} size="large" destroyOnHidden
        extra={<Button size="small" onClick={() => (slice === 'person' ? downloadCsv(`${doc.no}-人员数据留存.csv`, [PERSON_SLICE_HEAD, ...personRows]) : downloadCsv(`${doc.no}-业绩数据留存.csv`, [perf.head, ...perf.body]))}>导出 CSV</Button>}>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5 }}>留存时点 {snapAt}。以下为生成本单清单时所用数据的留存内容，不随源数据变化。</Typography.Paragraph>
        {slice && <Table size="small" rowKey={(_r, i) => String(i)} scroll={{ x: 'max-content' }} pagination={{ pageSize: 15, size: 'small', hideOnSinglePage: true, showSizeChanger: false, showTotal: (n) => `共 ${n.toLocaleString()} 条` }}
          dataSource={slice === 'person' ? personRows : perf.body}
          columns={(slice === 'person' ? PERSON_SLICE_HEAD : perf.head).map((h, i) => ({ title: h, render: (_v: unknown, r: (string | number)[]) => (typeof r[i] === 'number' ? (r[i] as number).toLocaleString() : r[i]) }))} />}
      </Drawer>
    </>
  );
}
