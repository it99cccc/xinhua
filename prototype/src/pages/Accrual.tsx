import { AccrualTasks } from './monitor/ExecutionPanels';
import { patchParams, safeExecutionReturn } from '@/utils/executionNavigation';
/** 月度预提：月末对全部在期方案按权责发生制预提（全冲全提，只提未兑现部分），审批后按科目汇总推送 SAP 并回写凭证号 */
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, Drawer, Flex, Segmented, Select, Space, Table, Tabs, Tag, Typography } from 'antd';
import { CheckCircleFilled, ExclamationCircleFilled } from '@ant-design/icons';
import { useLC, useAct } from '@/store/lifecycle';
import { useStore } from '@/store';
import { PageHeader } from '@/components/common';
import { DocLink, DocStatusTag, Kpi, Money, SchemeLink, Section } from '@/components/lc';
import { AdjustTrail, BasisTable, PairBlock, SapTable, VoucherLine } from '@/components/accrual/AccrualParts';
import { accrualState, genAccrual } from '@/utils/engine';
import { canSeeOrg, wan } from '@/utils/lc';
import { fmtYuan } from '@/utils/analysis';
import { MONTH_STATUS_COLOR, accrualUnits, docStatus, historicalChecks, monthChecks, monthInfo, pairOf, previewLines, sapIface, sapRows, traceOf, unitKey, unitOfScheme, type MonthInfo } from '@/utils/accrualView';
import { downloadCsv } from '@/utils/policyPayments';
import { pickTab } from '@/utils/form';
import { orgName } from '@/mock/library';
import { userOf } from '@/mock/users';

const TABS = ['docs', 'trace', 'sap', 'check'] as const;
const num: React.CSSProperties = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };

export default function Accrual() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { lc, user, can, today, visible } = useLC();
  const act = useAct();
  const { schemes } = useStore();
  const tab = pickTab(sp.get('tab'), TABS);
  const curMonth = today.slice(0, 7);
  const units = useMemo(() => accrualUnits(lc, visible, user), [lc, visible, user]);
  const [uSel, setUSel] = useState<string>(() => { const target = visible.find(s => s.id === sp.get('scheme')); return target ? unitKey(unitOfScheme(target)) : ''; });
  // 默认选中本机构可办理的单位
  const unit = units.find((u) => unitKey(u) === uSel) ?? units.find((u) => u.orgId === user.orgId) ?? units[0];
  const [open, setOpen] = useState<string | null>(null);

  const docs = lc.docs.filter((d) => d.type === 'accrual' && d.payload.accrualKind !== 'temporary' && d.status !== 'voided' && canSeeOrg(user, d.orgId, d.channel) && (!unit || (d.orgId === unit.orgId && d.channel === unit.channel)))
    .sort((a, b) => (b.payload.month ?? '').localeCompare(a.payload.month ?? '') || b.createdAt.localeCompare(a.createdAt));
  const years = [...new Set([curMonth.slice(0, 4), ...docs.map((d) => (d.payload.month ?? '').slice(0, 4))])].filter(Boolean).sort().reverse();
  const [ySel, setYSel] = useState<string>();
  const year = ySel && years.includes(ySel) ? ySel : years[0];
  const months = useMemo(() => (unit ? Array.from({ length: 12 }, (_x, i) => monthInfo(lc, schemes, unit, `${year}-${String(i + 1).padStart(2, '0')}`, today)) : []), [lc, schemes, unit, year, today]);

  // 本单位的子方案：有预提轨迹，或当前在期
  const mine = useMemo(() => (unit ? visible.filter((s) => unitKey(unitOfScheme(s)) === unitKey(unit)).map((s) => ({ s, rt: lc.runtimes.find((r) => r.schemeId === s.id)!, t: traceOf(lc, s.id) })).filter((x) => x.rt && (x.t.rows.length > 0 || ['running', 'settling'].includes(x.s.status))) : []), [lc, visible, unit]);
  const live = mine.filter((x) => ['running', 'settling'].includes(x.s.status));
  const balance = mine.reduce((a, x) => a + x.rt.accrued, 0);
  const canGen = can('accrual.create') && !!unit && unit.orgId === user.orgId;
  const st = canGen ? accrualState(lc, schemes, user, unit.channel, today) : undefined;
  const genMonth = st?.busy?.payload.month ?? st?.next;
  const gen = () => { if (!genMonth || !unit) return; const d = act((c) => genAccrual(c, genMonth, unit.channel as never), st?.busy ? undefined : '预提单已生成，请核对后提交'); if (d) nav(`/docs/${d}?${new URLSearchParams({ returnTo: `/accrual?${sp}`, scheme: sp.get('scheme') ?? '' })}`); };
  const approved = docs.filter((d) => d.status === 'approved');
  const lastApproved = approved[0];
  const cur = months.find((m) => m.month === curMonth) ?? (unit ? monthInfo(lc, schemes, unit, curMonth, today) : undefined);
  const checks = unit ? monthChecks(lc, schemes, unit, curMonth) : [];
  const passed = checks.filter((c) => c.ok).length;
  const sel: MonthInfo | undefined = open && unit ? monthInfo(lc, schemes, unit, open, today) : undefined;
  const selLines = sel ? sel.doc?.payload.accrual ?? (sel.status === '未生成' && sel.month === curMonth && unit ? previewLines(lc, schemes, unit, sel.month) : []) : [];
  const otherSap = lc.ifaces.filter((i) => i.system === 'SAP' && !['月度预提', '临时预提'].includes(i.biz) && (() => { const d = lc.docs.find((x) => x.id === i.docId); const s = d && schemes.find((x) => x.id === d.schemeIds[0]); return !!unit && !!s && unitKey(unitOfScheme(s)) === unitKey(unit); })());
  const unitText = unit ? `${orgName(unit.orgId)}｜${unit.channel}` : '';

  const exportTrace = () => downloadCsv(`预提余额与核销_${unitText}.csv`, [
    ['子方案', '预算科目', '方案期间', '预算占用', '已兑现', '累计计提', '兑现核销冲减', '冲回', '预提余额'],
    ...mine.map((x) => [x.s.basic.name, x.s.basic.budgetSubject ?? '', `${x.s.basic.periodStart} 至 ${x.s.basic.periodEnd}`, x.rt.occupied, x.rt.settled, x.t.accrued, x.t.writeoff, x.t.reversed, x.rt.accrued]),
  ]);

  return (
    <div className="page">
      {sp.get('returnTo') && <Button style={{ marginBottom: 12 }} onClick={() => nav(safeExecutionReturn(sp.get('returnTo')))}>返回方案执行</Button>}
      <PageHeader title="月度预提" desc="月末按权责发生制对全部在期方案预提，只提未兑现部分：统计期已结束的按实际数，未结束的按预估数；系统先行计算，可逐行调整并说明原因。全冲全提，审批通过后按机构、渠道、预算科目、成本中心汇总推送 SAP，凭证号回写。"
        extra={<Space>
          {units.length > 1 && <Select aria-label="机构与渠道" style={{ width: 200 }} value={unit ? unitKey(unit) : undefined} onChange={setUSel} options={units.map((u) => ({ value: unitKey(u), label: `${orgName(u.orgId)}｜${u.channel}` }))} />}
          {canGen && <Button type="primary" disabled={!genMonth} onClick={gen}>{st?.busy ? `查看 ${genMonth} 预提单` : genMonth ? `生成 ${genMonth} 预提单` : `${st?.last ?? ''} 已完成预提`}</Button>}
        </Space>} />
      <AccrualTasks schemeId={visible.some(s => s.id === sp.get('scheme')) ? sp.get('scheme')! : undefined} />
      {!unit && <Alert style={{ marginBottom: 12 }} type="info" showIcon title="权限范围内没有在期方案与预提单。" />}
      {canGen && st && <Alert style={{ marginBottom: 12 }} type="info" showIcon title={st.busy ? `${unitText} ${st.busy.payload.month} 预提单 ${st.busy.no} 正在办理中，办结或作废后方可生成其他月份` : st.next ? `${unitText} 当前可生成 ${st.next} 预提单${st.last ? `（最近已完成 ${st.last}）` : ''}` : `${unitText} ${st.last} 已完成预提，下一月份到期后方可生成`}
        description="预提按月逐期办理、全冲全提：已完成预提的月份不能补做或重做；同一机构、渠道只允许一张在办预提单。" />}
      {unit && !canGen && <Alert style={{ marginBottom: 12 }} type="info" showIcon title="月度预提由本机构财务审核岗按渠道生成并提交，渠道部门负责人确认、预算管理岗复核后推送 SAP。" />}
      {unit && <>
        <div className="kpi-grid">
          <Kpi label="在期方案" value={live.length} unit="个" hint={unitText} />
          <Kpi label="当前预提余额" value={wan(balance)} hint="已预提未兑现" onClick={() => setSp(prev => patchParams(prev, { tab: 'trace' }), { replace: true })} />
          <Kpi label="最近一次预提" value={lastApproved?.payload.month ?? '—'} hint={lastApproved ? `${wan(lastApproved.amount)}，${lastApproved.payload.voucher ? `凭证 ${lastApproved.payload.voucher}` : docStatus(lc, lastApproved)}` : undefined} />
          <Kpi label={`${curMonth} 预提`} value={cur?.status ?? '—'} hint={cur?.doc ? cur.doc.no : cur?.count ? `应纳入 ${cur.count} 个子方案` : undefined} color={cur ? MONTH_STATUS_COLOR[cur.status] : undefined} onClick={() => setOpen(curMonth)} />
          <Kpi label="月结检查" value={`${passed} / ${checks.length}`} unit="项通过" color={passed === checks.length ? '#059669' : '#d97706'} onClick={() => setSp(prev => patchParams(prev, { tab: 'check' }), { replace: true })} />
        </div>
        <Section title="月度清单" extra={<Space size={12}>{years.length > 1 && <Segmented size="small" value={year} onChange={(v) => setYSel(String(v))} options={years.map((y) => ({ value: y, label: `${y}年` }))} />}<span className="muted">点击月份查看计提依据与推送汇总</span></Space>}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
            {months.map((m) => {
              const dim = m.status === '未到期' || m.status === '无在期方案';
              return (
                <div key={m.month} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(m.month); } }} aria-label={`${m.month} ${m.status}`} onClick={() => setOpen(m.month)}
                  style={{ border: `1px solid ${m.month === curMonth ? '#1d4ed8' : '#e5e7eb'}`, borderRadius: 8, padding: '8px 10px', cursor: 'pointer', background: dim ? '#fafafa' : '#fff' }}>
                  <Flex justify="space-between" align="center"><b style={{ color: dim ? '#9ca3af' : '#111827' }}>{Number(m.month.slice(5))} 月</b><span style={{ fontSize: 12, color: MONTH_STATUS_COLOR[m.status] }}>● {m.status}</span></Flex>
                  <div style={{ ...num, fontSize: 15, fontWeight: 600, color: dim ? '#c0c4cc' : '#111827', marginTop: 2 }}>{m.amount == null ? '—' : wan(m.amount)}</div>
                  <div style={{ fontSize: 12, color: '#8a919c', minHeight: 18 }}>{m.doc ? `${m.count} 个子方案${m.adjusted ? `，调整 ${m.adjusted} 项` : ''}` : m.status === '未生成' ? `应纳入 ${m.count} 个子方案` : ''}</div>
                </div>
              );
            })}
          </div>
        </Section>
        <Tabs activeKey={tab} onChange={(k) => setSp(prev => patchParams(prev, { tab: k === 'docs' ? undefined : k }), { replace: true })} items={[
          { key: 'docs', label: `预提单（${docs.length}）`, children:
            <Table size="middle" rowKey="id" dataSource={docs} pagination={{ pageSize: 8, hideOnSinglePage: true }} scroll={{ x: 'max-content' }} locale={{ emptyText: '暂无预提单' }}
              columns={[
                { title: '单据编号', width: 150, render: (_v, d) => <DocLink doc={d} /> },
                { title: '预提月份', width: 100, render: (_v, d) => <a onClick={() => setOpen(d.payload.month!)}>{d.payload.month}</a> },
                { title: '子方案数', width: 90, align: 'right', render: (_v, d) => d.payload.accrual?.length },
                { title: '冲回上月（元）', width: 140, align: 'right', render: (_v, d) => <Money v={pairOf(d.payload.accrual ?? []).reverse} /> },
                { title: '本月计提（元）', width: 150, align: 'right', render: (_v, d) => <Money v={d.amount} strong /> },
                { title: '人工调整', width: 100, render: (_v, d) => { const n = d.payload.accrual?.filter((l) => (l.submitted ?? l.final) !== l.calc).length ?? 0; return n ? <Tag color="gold" style={{ marginInlineEnd: 0 }}>{n} 项</Tag> : '无'; } },
                { title: '办理状态', width: 110, render: (_v, d) => { const s = docStatus(lc, d); return <span style={{ color: MONTH_STATUS_COLOR[s] }}>● {s}</span>; } },
                { title: 'SAP 凭证', width: 170, render: (_v, d) => d.payload.voucher ?? '—' },
                { title: '发起', render: (_v, d) => `${userOf(d.createdBy)?.name ?? ''}　${(d.submittedAt ?? d.createdAt).slice(0, 16)}` },
                { title: '单据状态', width: 90, render: (_v, d) => <DocStatusTag status={d.status} /> },
              ]} /> },
          { key: 'trace', label: '预提余额与核销', children: <>
            <Flex justify="space-between" align="center" style={{ marginBottom: 8 }}>
              <Typography.Text type="secondary" style={{ fontSize: 13 }}>预提余额 = 累计计提 − 兑现核销冲减 − 冲回。兑现核销时按核销金额冲减预提余额；方案结清、终止或占用调减后，余额超出部分即时冲回。</Typography.Text>
              <Button size="small" onClick={exportTrace} disabled={!mine.length}>导出</Button>
            </Flex>
            <Table size="middle" rowKey={(x) => x.s.id} dataSource={mine} pagination={{ pageSize: 10, hideOnSinglePage: true }} scroll={{ x: 'max-content' }} locale={{ emptyText: '没有预提记录' }}
              expandable={{ rowExpandable: (x) => x.t.rows.length > 0, expandedRowRender: (x) => (
                <Table size="small" rowKey="id" dataSource={x.t.rows} pagination={false}
                  columns={[
                    { title: '时间', width: 150, dataIndex: 'time' },
                    { title: '事项', width: 120, render: (_v, r) => <Tag color={r.kind === '月末计提' ? 'blue' : r.kind === '兑现核销冲减' ? 'green' : 'default'} style={{ marginInlineEnd: 0 }}>{r.kind}</Tag> },
                    { title: '预提变动（元）', width: 150, align: 'right', render: (_v, r) => <span style={{ ...num, color: r.delta < 0 ? '#dc2626' : undefined }}>{r.delta > 0 ? '+' : '−'}{fmtYuan(Math.abs(r.delta))}</span> },
                    { title: '变动后预提余额（元）', width: 170, align: 'right', render: (_v, r) => <b style={num}>{fmtYuan(r.balance)}</b> },
                    { title: '关联单据', width: 150, render: (_v, r) => <DocLink doc={lc.docs.find((d) => d.id === r.docId)} /> },
                    { title: '说明', dataIndex: 'note' },
                  ]} />
              ) }}
              columns={[
                { title: '子方案', render: (_v, x) => <SchemeLink s={x.s} tab="settle" /> },
                { title: '预算科目', width: 200, render: (_v, x) => x.s.basic.budgetSubject },
                { title: '方案期间', width: 200, render: (_v, x) => `${x.s.basic.periodStart} 至 ${x.s.basic.periodEnd}` },
                { title: '预算占用（元）', width: 140, align: 'right', render: (_v, x) => <Money v={x.rt.occupied} /> },
                { title: '已兑现（元）', width: 130, align: 'right', render: (_v, x) => <Money v={x.rt.settled || null} /> },
                { title: '累计计提（元）', width: 140, align: 'right', render: (_v, x) => <Money v={x.t.accrued || null} /> },
                { title: '兑现核销冲减（元）', width: 150, align: 'right', render: (_v, x) => <Money v={x.t.writeoff || null} /> },
                { title: '冲回（元）', width: 120, align: 'right', render: (_v, x) => <Money v={x.t.reversed || null} /> },
                { title: '预提余额（元）', width: 140, align: 'right', render: (_v, x) => <Money v={x.rt.accrued} strong /> },
              ]}
              summary={() => (mine.length > 1 ? <Table.Summary.Row style={{ background: '#fafafa' }}>{['', <b>合计</b>, '', '', <Money v={mine.reduce((a, x) => a + x.rt.occupied, 0)} strong />, <Money v={mine.reduce((a, x) => a + x.rt.settled, 0)} strong />, <Money v={mine.reduce((a, x) => a + x.t.accrued, 0)} strong />, <Money v={mine.reduce((a, x) => a + x.t.writeoff, 0)} strong />, <Money v={mine.reduce((a, x) => a + x.t.reversed, 0)} strong />, <Money v={balance} strong />].map((c, i) => <Table.Summary.Cell key={i} index={i} align={i > 3 ? 'right' : undefined}>{c}</Table.Summary.Cell>)}</Table.Summary.Row> : null)} />
          </> },
          { key: 'sap', label: `SAP 推送与凭证（${approved.length}）`, children: <>
            <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>预提明细按子方案保存在本系统；推送 SAP 时按机构、渠道、预算科目、财务科目、成本中心汇总，多个方案共用同一科目时按科目归集，报文不含方案编号与明细。展开一行查看推送汇总。</Typography.Paragraph>
            <Table size="middle" rowKey="id" dataSource={approved} pagination={{ pageSize: 10, hideOnSinglePage: true }} scroll={{ x: 'max-content' }} locale={{ emptyText: '暂无已推送的预提单' }}
              expandable={{ expandedRowRender: (d) => <SapTable lines={d.payload.accrual ?? []} /> }}
              columns={[
                { title: '预提月份', width: 100, render: (_v, d) => d.payload.month },
                { title: '预提单', width: 150, render: (_v, d) => <DocLink doc={d} /> },
                { title: '推送时间', width: 150, render: (_v, d) => sapIface(lc, d)?.time ?? '—' },
                { title: '汇总行数', width: 90, align: 'right', render: (_v, d) => sapRows(lc, d.payload.accrual ?? []).length },
                { title: '推送金额（元）', width: 150, align: 'right', render: (_v, d) => <Money v={d.amount} strong /> },
                { title: '推送状态', width: 100, render: (_v, d) => { const i = sapIface(lc, d); return <Tag color={i?.status === '成功' ? 'success' : i?.status === '失败' ? 'error' : 'processing'} style={{ marginInlineEnd: 0 }}>{i?.status ?? '无推送记录'}</Tag>; } },
                { title: '凭证号', width: 180, render: (_v, d) => d.payload.voucher ?? <Typography.Text type="warning">未回写</Typography.Text> },
                { title: '凭证回写', render: (_v, d) => (d.payload.voucher ? <span style={{ color: '#059669' }}>● 已回写</span> : <span style={{ color: '#d97706' }}>● 待回写</span>) },
              ]} />
            {otherSap.length > 0 && <Section title={`即时冲回推送（${otherSap.length}）`} style={{ marginTop: 12 }} extra={<span className="muted">方案结清、终止或占用调减时冲回预提余额</span>}>
              <Table size="small" rowKey="id" dataSource={otherSap} pagination={false}
                columns={[{ title: '时间', width: 150, dataIndex: 'time' }, { title: '业务', width: 110, dataIndex: 'biz' }, { title: '内容', dataIndex: 'summary' }, { title: '金额（元）', width: 150, align: 'right', render: (_v, i) => <Money v={i.amount} /> }, { title: '关联单据', width: 150, render: (_v, i) => <DocLink doc={lc.docs.find((d) => d.id === i.docId)} /> }, { title: '状态', width: 90, dataIndex: 'status' }]} />
            </Section>}
          </> },
          { key: 'check', label: `月结检查（${passed}/${checks.length}）`, children:
            <Section title={`${curMonth} 月结检查｜${unitText}`} extra={<span className="muted">全部通过后本月预提办结</span>}>
              {checks.map((c) => (
                <Flex key={c.key} gap={10} align="flex-start" style={{ padding: '8px 0', borderBottom: '1px solid #f0f0f0' }}>
                  {c.ok ? <CheckCircleFilled style={{ color: '#059669', fontSize: 16, marginTop: 3 }} /> : <ExclamationCircleFilled style={{ color: '#d97706', fontSize: 16, marginTop: 3 }} />}
                  <div style={{ flex: 1 }}>
                    <div><b>{c.title}</b>　<span style={{ color: c.ok ? '#059669' : '#d97706', fontSize: 13 }}>{c.ok ? '通过' : '未通过'}</span></div>
                    <div className="muted" style={{ fontSize: 13 }}>{c.detail}
                      {!c.ok && c.schemeIds?.map((id) => <span key={id} style={{ marginLeft: 10 }}><SchemeLink s={schemes.find((s) => s.id === id)} tab="settle" /></span>)}
                      {c.docIds?.map((id) => <span key={id} style={{ marginLeft: 10 }}><DocLink doc={lc.docs.find((d) => d.id === id)} /></span>)}
                    </div>
                  </div>
                  {c.key === 'doc' && !c.ok && canGen && genMonth === curMonth && <Button size="small" type="primary" onClick={gen}>{st?.busy ? '查看预提单' : '生成预提单'}</Button>}
                </Flex>
              ))}
            </Section> },
        ]} />
      </>}

      <Drawer title={sel ? `${sel.month} 预提｜${unitText}` : ''} open={!!sel} onClose={() => setOpen(null)} size={980} destroyOnHidden
        extra={sel?.doc ? <Button type="primary" onClick={() => nav(`/docs/${sel.doc!.id}`)}>打开预提单</Button> : sel && canGen && genMonth === sel.month ? <Button type="primary" onClick={gen}>生成预提单</Button> : null}>
        {sel && <>
          <Flex gap={16} align="center" wrap style={{ marginBottom: 12 }}>
            <span style={{ color: MONTH_STATUS_COLOR[sel.status], fontWeight: 600 }}>● {sel.status}</span>
            {sel.doc && <span>预提单 <DocLink doc={sel.doc} /></span>}
            {sel.doc && <span className="muted">{userOf(sel.doc.createdBy)?.name} 发起于 {(sel.doc.submittedAt ?? sel.doc.createdAt).slice(0, 16)}</span>}
          </Flex>
          {!sel.doc && sel.status === '未到期' && <Alert type="info" showIcon title="该月份尚未到期，月末后方可生成预提单。" />}
          {!sel.doc && sel.status === '无在期方案' && <Alert type="info" showIcon title="该月月末没有在期方案，无需预提。" />}
          {!sel.doc && sel.status === '未生成' && sel.month !== curMonth && <Alert type="warning" showIcon title="该月月末有在期方案，但未办理预提。" />}
          {!sel.doc && selLines.length > 0 && <Alert style={{ marginBottom: 12 }} type="warning" showIcon title={`尚未生成预提单。以下为按当前数据测算的结果：应纳入 ${selLines.length} 个子方案，预计计提 ${fmtYuan(pairOf(selLines).accrue)} 元。`} />}
          {sel.month < curMonth && <Section title="历史月结核对">
            {sel.doc ? <Table size="small" rowKey="title" pagination={false} dataSource={historicalChecks(lc, sel.doc)} columns={[
              { title: '核对项', dataIndex: 'title' }, { title: '结果', dataIndex: 'state' }, { title: '单据依据', dataIndex: 'detail' },
            ]} /> : <Typography.Text type="secondary">该月未留存预提单，无法复核当时的计提与占用。</Typography.Text>}
          </Section>}
          {selLines.length > 0 && <>
            <Section title="冲回与计提（全冲全提）"><PairBlock pair={pairOf(selLines)} /></Section>
            <Section title="计提依据" extra={<span className="muted">系统计算 = 累计应计 − 已兑现，且不超过未兑现占用</span>}><BasisTable lines={selLines} month={sel.month} /></Section>
            <Section title={sel.doc?.status === 'approved' ? 'SAP 推送汇总' : 'SAP 推送汇总预览'}>
              <SapTable lines={selLines} />
              {sel.doc && <div style={{ marginTop: 8 }}><VoucherLine doc={sel.doc} /></div>}
            </Section>
            {sel.doc && <Section title="人工调整记录"><AdjustTrail doc={sel.doc} /></Section>}
          </>}
        </>}
      </Drawer>
    </div>
  );
}
