/**
 * 兑现中心：按办理流程分段——待发起兑现（自动兑现 / 手工兑现）→ 清单核对中 → 审批中 → 待推送发放 → 已发放 → 追回冲销；
 * 下设待发起、兑现单、期次总表、发放批次、追回冲销五个页签，筛选条件（机构、渠道、方案、期次、兑现方式）对各页签同时生效。
 */
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Flex, Segmented, Select, Space, Table, Tabs, Tag, Tooltip, Typography } from 'antd';
import type { Doc } from '@/types/lifecycle';
import type { Scheme } from '@/types/scheme';
import { useLC, useAct } from '@/store/lifecycle';
import { useStore } from '@/store';
import { PageHeader } from '@/components/common';
import { DocLink, DocStatusTag, DocTypeTag, Kpi, Money, SchemeLink } from '@/components/lc';
import { BizError, dueAmount, duePeriods, genSettle, holdSettle, pushCommission } from '@/utils/engine';
import { SETTLE_CYCLE_NAME, canOperate, canSeeOrg, dayNum, settleCycle, settleNet, settlePay, wan, yuan } from '@/utils/lc';
import { sumMoney } from '@/utils/policyPayments';
import { STAGE_COLOR, STAGE_NAME, adjustRecords, batchState, clawProgress, clawSourceDoc, isPendingPay, mergePay, methodOf, payNetOf, payWay, pendingPaySum, periodBoard, stageOf, type PeriodCell, type SettleMethod, type Stage } from '@/utils/settleView';
import { BATCH_COLOR, BatchDrawer } from '@/components/settle/BatchDrawer';
import { ClawbackModal } from '@/components/settle/ClawbackModal';
import { orgName } from '@/mock/library';
import { userOf } from '@/mock/users';

const METHOD_COLOR: Record<SettleMethod, string> = { 自动兑现: 'blue', 手工兑现: 'purple' };
const MethodTag = ({ m }: { m: SettleMethod }) => <Tag color={METHOD_COLOR[m]} style={{ marginInlineEnd: 0 }}>{m}</Tag>;
type StageKey = 'all' | Stage;

export default function SettleCenter() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { lc, user, can, today, visible } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const [clawOpen, setClawOpen] = useState(false);
  const [preview, setPreview] = useState<{ title: string; docs: Doc[] } | null>(null);
  const [fOrg, setFOrg] = useState<string>(); const [fCh, setFCh] = useState<string>(); const [fScheme, setFScheme] = useState<string>();
  const [fMonth, setFMonth] = useState<string>(); const [fMethod, setFMethod] = useState<SettleMethod>();
  const [stage, setStage] = useState<StageKey>('all');
  const tab = sp.get('tab') ?? 'due';
  const openBatch = lc.batches.find((b) => b.id === sp.get('batch'));
  const go = (k: string, st?: StageKey) => { setStage(st ?? 'all'); setSp(k === 'due' ? {} : { tab: k }, { replace: true }); };
  const sOf = (id?: string) => schemes.find((s) => s.id === id);
  const rtOf = (id?: string) => lc.runtimes.find((r) => r.schemeId === id);
  const year = today.slice(0, 4); const month = today.slice(0, 7);

  /* ---------- 筛选 ---------- */
  const okScheme = (s?: Scheme) => !!s && (!fOrg || s.basic.orgId === fOrg) && (!fCh || s.basic.channel === fCh) && (!fScheme || s.id === fScheme) && (!fMethod || methodOf(rtOf(s.id)) === fMethod);
  const okDoc = (d: Doc) => (!fOrg || d.orgId === fOrg) && (!fCh || d.channel === fCh) && (!fScheme || d.schemeIds[0] === fScheme);
  const pool = useMemo(() => visible.filter((s) => lc.docs.some((d) => (d.type === 'settle' || d.type === 'clawback') && d.schemeIds[0] === s.id) || duePeriods(lc, s, today).length > 0 || ['running', 'settling'].includes(s.status)), [visible, lc, today]);
  const boards = useMemo(() => pool.map((s) => ({ s, rt: lc.runtimes.find((r) => r.schemeId === s.id)!, cells: periodBoard(lc, s, today) })).filter((x) => x.cells.length), [pool, lc, today]);
  const months = useMemo(() => [...new Set(boards.flatMap((x) => x.cells.map((c) => c.end.slice(0, 7))))].sort().reverse(), [boards]);

  const due = visible.filter(okScheme).flatMap((s) => duePeriods(lc, s, today).filter((p) => !fMonth || p.end.startsWith(fMonth)).map((p) => {
    const rt = rtOf(s.id)!; const method = methodOf(rt);
    return { s, p, rt, method, est: method === '自动兑现' ? Math.max(0, dueAmount(lc, s, rt, p.end) - holdSettle(lc, s.id)) : null };
  }));
  const ready = due.filter((x) => !x.p.blocked);
  const docsAll = lc.docs.filter((d) => d.type === 'settle' && canSeeOrg(user, d.orgId, d.channel) && okDoc(d) && (!fMonth || (d.payload.periodEnd ?? '').startsWith(fMonth)) && (!fMethod || methodOf(rtOf(d.schemeIds[0]), d) === fMethod));
  const by = (st: Stage) => docsAll.filter((d) => stageOf(d) === st);
  const docs = stage === 'all' ? docsAll : by(stage);
  const claws = lc.docs.filter((d) => d.type === 'clawback' && canSeeOrg(user, d.orgId, d.channel) && okDoc(d));
  const pending = lc.docs.filter((d) => isPendingPay(d) && canSeeOrg(user, d.orgId, d.channel) && okDoc(d));
  const netOf = payNetOf;
  const pend = pendingPaySum(pending);
  const pendNet = pend.net;
  const pendGroups = [...new Set(pending.map((d) => `${d.orgId}|${d.channel}`))].map((k) => ({ key: k, list: pending.filter((d) => `${d.orgId}|${d.channel}` === k) }));
  const batches = lc.batches.filter((b) => canSeeOrg(user, b.orgId, b.channel) && (!fOrg || b.orgId === fOrg) && (!fCh || b.channel === fCh) && (!fScheme || b.docIds.some((id) => lc.docs.find((d) => d.id === id)?.schemeIds[0] === fScheme)));
  const waitBatches = batches.filter((b) => batchState(lc, b) !== '已回执');
  const paidYear = by('paid').filter((d) => (d.finishedAt ?? '').startsWith(year));
  const grossYear = sumMoney(paidYear.map(settleNet));
  const clawDone = claws.filter((d) => d.status === 'approved');
  // 已发放净额只扣减已实际扣回、到账或抵扣完毕的追回；已审批但尚未执行的另行列示
  const clawYearAll = clawDone.filter((d) => (d.finishedAt ?? '').startsWith(year));
  const clawYear = sumMoney(clawYearAll.filter((d) => clawProgress(lc, d).done).map((d) => d.amount));
  const clawWait = clawYearAll.filter((d) => !clawProgress(lc, d).done);
  const clawOpenN = claws.filter((d) => d.status === 'approving' || (d.status === 'approved' && !clawProgress(lc, d).done)).length;
  const drafts = by('draft'); const adjusted = drafts.filter((d) => (d.payload.rows ?? []).some((r) => r.adjust)).length;
  const returned = by('returned').length;
  const filtered = !!(fOrg || fCh || fScheme || fMonth || fMethod);

  const mayGen = (s: Scheme) => can('settle.create') && canOperate(user, s.basic.orgId, s.basic.channel);
  const gen = (sid: string, period: string, method: SettleMethod) => { const d = act((c) => genSettle(c, sid, period), method === '自动兑现' ? '兑现清单已生成，请核对后提交' : '兑现单已建立，请导入兑现清单'); if (d) nav(`/docs/${d}`); };
  const push = (list: Doc[]) => {
    const ch = list[0].channel;
    const ok = act((c) => {
      const m = mergePay(c.w.lc, c.w.schemes, list.filter((d) => canOperate(c.user, d.orgId, d.channel)));
      if (Math.round(m.total * 100) !== Math.round(m.docTotal * 100)) throw new BizError(`总额校验不一致：各单实发净额合计 ${yuan(m.docTotal)} 元，按工号合并后合计 ${yuan(m.total)} 元，不能推送`);
      return pushCommission(c, month, ch);
    }, `${ch}渠道发放批次已推送佣金系统，兑现已核销`);
    if (ok) { setPreview(null); go('batch'); }
  };

  const cellTag = (c: PeriodCell, s: Scheme, method: SettleMethod) => {
    const name = c.state === '未到期' || c.state === '待发起' ? c.state : STAGE_NAME[c.state];
    const color = c.state === '未到期' ? 'default' : c.state === '待发起' ? 'orange' : STAGE_COLOR[c.state];
    const canStart = c.state === '待发起' && !c.blocked && mayGen(s);
    const tip = c.state === '待发起' ? (c.blocked ?? (canStart ? `统计截止 ${c.end}，点击${method === '自动兑现' ? '生成兑现清单' : '导入兑现清单'}` : `统计截止 ${c.end}`)) : c.doc ? `${c.doc.no}｜应兑 ${yuan(settleNet(c.doc))} 元` : `统计截止 ${c.end}`;
    return <Tooltip key={c.label} title={tip}><Tag color={color} variant="filled" style={{ cursor: c.doc || canStart ? 'pointer' : 'default', marginInlineEnd: 0 }}
      onClick={() => (c.doc ? nav(`/docs/${c.doc.id}`) : canStart ? gen(s.id, c.label, method) : undefined)}>{c.label}　{name}</Tag></Tooltip>;
  };

  return (
    <div className="page">
      <PageHeader title="兑现中心" desc="按期次办理兑现：规则配置的方案由系统按规则生成兑现清单，台账登记的方案导入兑现清单；清单审定后按人合并推送佣金系统发放，发放后可追回冲销。"
        extra={can('settle.create') && <Button onClick={() => setClawOpen(true)}>发起追回冲销</Button>} />

      <Card size="small" style={{ marginBottom: 12 }} styles={{ body: { padding: '10px 14px' } }}>
        <Flex gap={8} wrap align="center">
          <Select aria-label="机构" allowClear placeholder="全部机构" style={{ width: 150 }} value={fOrg} onChange={setFOrg} options={[...new Set(pool.map((s) => s.basic.orgId))].map((o) => ({ value: o, label: orgName(o) }))} />
          <Select aria-label="渠道" allowClear placeholder="全部渠道" style={{ width: 120 }} value={fCh} onChange={setFCh} options={[...new Set(pool.map((s) => s.basic.channel))].map((o) => ({ value: o, label: o }))} />
          <Select aria-label="方案" allowClear showSearch optionFilterProp="label" placeholder="全部方案" style={{ width: 300 }} value={fScheme} onChange={setFScheme} options={pool.filter((s) => (!fOrg || s.basic.orgId === fOrg) && (!fCh || s.basic.channel === fCh)).map((s) => ({ value: s.id, label: s.basic.name }))} />
          <Select aria-label="期次" allowClear placeholder="全部期次（统计截止月份）" style={{ width: 210 }} value={fMonth} onChange={setFMonth} options={months.map((m) => ({ value: m, label: `${m.slice(0, 4)}年${Number(m.slice(5))}月截止` }))} />
          <Select aria-label="兑现方式" allowClear placeholder="全部兑现方式" style={{ width: 150 }} value={fMethod} onChange={setFMethod} options={(['自动兑现', '手工兑现'] as const).map((m) => ({ value: m, label: m }))} />
          {filtered && <a onClick={() => { setFOrg(undefined); setFCh(undefined); setFScheme(undefined); setFMonth(undefined); setFMethod(undefined); }}>清除筛选</a>}
        </Flex>
      </Card>

      <div className="kpi-grid">
        <Kpi label="① 待发起兑现" value={ready.length} unit="期" color={ready.length ? '#d97706' : undefined} onClick={() => go('due')}
          hint={`自动兑现 ${ready.filter((x) => x.method === '自动兑现').length} 期，预计应兑 ${wan(sumMoney(ready.map((x) => x.est ?? 0)))}；手工兑现 ${ready.filter((x) => x.method === '手工兑现').length} 期${due.length > ready.length ? `；另有 ${due.length - ready.length} 期待前期办结` : ''}`} />
        <Kpi label="② 清单核对中" value={drafts.length} unit="张" onClick={() => go('docs', 'draft')} hint={`应兑 ${wan(sumMoney(drafts.map(settleNet)))}；${adjusted} 张有调整${returned ? `；另有 ${returned} 张已退回` : ''}`} />
        <Kpi label="③ 审批中" value={by('approving').length} unit="张" onClick={() => go('docs', 'approving')} hint={`应兑 ${wan(sumMoney(by('approving').map(settleNet)))}`} />
        <Kpi label="④ 待推送发放" value={pending.length} unit="张" color={pending.length ? '#1d4ed8' : undefined} onClick={() => go('batch')} hint={pending.length ? `${pend.countText}；实发净额 ${wan(pendNet)}${pend.claws ? `（兑现 ${wan(pend.pay)} − 追回 ${wan(pend.claw)}）` : ''}` : '没有待推送的已审定单据'} />
        <Kpi label={`⑤ 已发放（${year}年）`} value={paidYear.length} unit="张" onClick={() => go('docs', 'paid')} hint={`兑现 ${wan(grossYear)} − 已扣回 ${wan(clawYear)} = 净额 ${wan(sumMoney([grossYear, -clawYear]))}${clawWait.length ? `；另有 ${clawWait.length} 张追回已审批待扣回 ${wan(sumMoney(clawWait.map((d) => d.amount)))}` : ''}${waitBatches.length ? `；${waitBatches.length} 个批次待回执` : ''}`} />
        <Kpi label="⑥ 追回冲销" value={claws.length} unit="张" onClick={() => go('claw')} hint={`已审批通过 ${wan(sumMoney(clawDone.map((d) => d.amount)))}，其中已扣回 ${wan(sumMoney(clawDone.filter((d) => clawProgress(lc, d).done).map((d) => d.amount)))}${clawOpenN ? `；${clawOpenN} 张在办` : ''}`} />
      </div>

      <Tabs activeKey={tab} onChange={(k) => go(k)} items={[
        { key: 'due', label: `待发起（${ready.length}）`, children: <>
          <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 8 }}>统计期已结束、尚未发起兑现的期次。自动兑现：系统按方案规则与适用版本生成兑现清单，生成后可逐行调整并登记原因；手工兑现：台账登记的方案在兑现时导入线下核定的兑现清单。未在系统立项的方案不能发起兑现。</Typography.Paragraph>
          <Table size="middle" rowKey={(x) => x.s.id + x.p.label} dataSource={due} pagination={{ pageSize: 12, hideOnSinglePage: true }} locale={{ emptyText: '没有统计期已结束、待发起兑现的期次' }}
            columns={[
              { title: '子方案', render: (_v, x) => <SchemeLink s={x.s} tab="settle" /> },
              { title: '兑现方式', width: 100, render: (_v, x) => <MethodTag m={x.method} /> },
              { title: '期次', width: 140, render: (_v, x) => <span>{x.p.label}{x.p.final && <Tag style={{ marginInlineStart: 6 }}>末期</Tag>}</span> },
              { title: '统计截止日', width: 110, render: (_v, x) => x.p.end },
              { title: '已结束', width: 80, render: (_v, x) => { const n = dayNum(today) - dayNum(x.p.end); return <span style={{ color: n > 10 ? '#dc2626' : undefined }}>{n} 天</span>; } },
              { title: '预算占用（元）', width: 130, align: 'right', render: (_v, x) => <Money v={x.rt.occupied} /> },
              { title: '已兑现（元）', width: 120, align: 'right', render: (_v, x) => <Money v={x.rt.settled || null} /> },
              { title: '预计应兑（元）', width: 140, align: 'right', render: (_v, x) => (x.est == null ? <span className="muted">以导入清单为准</span> : <Money v={x.est} />) },
              { title: '操作', width: 200, render: (_v, x) => (x.p.blocked ? <span className="muted">{x.p.blocked}</span> : mayGen(x.s) ? <a onClick={() => gen(x.s.id, x.p.label, x.method)}>{x.method === '自动兑现' ? '生成兑现清单' : '导入兑现清单'}</a> : <span className="muted">由方案经办人发起</span>) },
            ]} />
        </> },
        { key: 'docs', label: `兑现单（${docsAll.length}）`, children: <>
          <Segmented style={{ marginBottom: 8 }} value={stage} onChange={(v) => setStage(v as StageKey)}
            options={[{ value: 'all', label: `全部 ${docsAll.length}` }, ...(['draft', 'approving', 'pending', 'paid', 'returned', 'voided'] as const).filter((k) => by(k).length || k === stage).map((k) => ({ value: k, label: `${STAGE_NAME[k]} ${by(k).length}` }))]} />
          <Table size="middle" rowKey="id" dataSource={docs} pagination={{ pageSize: 12, hideOnSinglePage: true }} locale={{ emptyText: '暂无兑现单' }}
            columns={[
              { title: '单据编号', width: 128, render: (_v, d) => <DocLink doc={d} /> },
              { title: '子方案 / 期次', render: (_v, d) => <div><SchemeLink s={sOf(d.schemeIds[0])} tab="settle" /><div className="muted">{d.payload.period}　{methodOf(rtOf(d.schemeIds[0]), d)}</div></div> },
              { title: '人数', width: 64, align: 'right', render: (_v, d) => (d.payload.people ?? 0).toLocaleString() },
              { title: '清单金额 / 调整（元）', width: 150, align: 'right', render: (_v, d) => { const r = adjustRecords(d); const sum = sumMoney(r.map((x) => x.delta)); return <div><Money v={sumMoney((d.payload.orgRows ?? []).map((o) => o.amount))} />{r.length > 0 && <div><Typography.Text type="warning" style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>调整 {r.length} 笔 {sum >= 0 ? '+' : '−'}{yuan(Math.abs(sum))}</Typography.Text></div>}</div>; } },
              { title: '应兑（元）', width: 116, align: 'right', render: (_v, d) => <Money v={settleNet(d)} strong /> },
              { title: '实发（元）', width: 116, align: 'right', render: (_v, d) => <Money v={settlePay(d)} /> },
              { title: '办理阶段', width: 104, render: (_v, d) => <Tag color={STAGE_COLOR[stageOf(d)]} style={{ marginInlineEnd: 0 }}>{STAGE_NAME[stageOf(d)]}</Tag> },
              { title: '当前环节 / 发放', width: 156, render: (_v, d) => {
                const cur = d.steps.find((x) => x.status === 'current'); const b = lc.batches.find((x) => x.id === d.payload.batchId);
                if (d.status === 'approving') return cur ? `${cur.name}（${userOf(cur.userId ?? '')?.name ?? ''}）` : '—';
                if (d.status === 'draft') return `${userOf(d.createdBy)?.name ?? ''} 核对中`;
                if (d.status !== 'approved') return '—';
                return b ? <a onClick={() => setSp({ tab: 'batch', batch: b.id })}>{b.no}</a> : d.payload.pay === 'pending' ? '待合批推送' : payWay(sOf(d.schemeIds[0]), d).includes('预算划拨') ? '预算划拨' : '不经佣金系统';
              } },
            ]} />
        </> },
        { key: 'period', label: `期次总表（${boards.filter((x) => okScheme(x.s)).length}）`, children: <>
          <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 8 }}>各子方案按兑现周期划分的全部期次及办理状态。期次按顺序办理，前一期兑现单审批通过后方可发起后一期；点击期次可进入对应兑现单。</Typography.Paragraph>
          <Table size="middle" rowKey={(x) => x.s.id} dataSource={boards.filter((x) => okScheme(x.s)).map((x) => ({ ...x, cells: x.cells.filter((c) => !fMonth || c.end.startsWith(fMonth)) })).filter((x) => x.cells.length)} pagination={{ pageSize: 12, hideOnSinglePage: true }} locale={{ emptyText: '暂无兑现期次' }}
            columns={[
              { title: '子方案', width: 300, render: (_v, x) => <SchemeLink s={x.s} tab="settle" /> },
              { title: '兑现方式', width: 100, render: (_v, x) => <MethodTag m={methodOf(x.rt)} /> },
              { title: '兑现周期', width: 110, render: (_v, x) => SETTLE_CYCLE_NAME[settleCycle(x.s)] },
              { title: '期次与办理状态', render: (_v, x) => <Flex gap={6} wrap>{x.cells.map((c) => cellTag(c, x.s, methodOf(x.rt)))}</Flex> },
              { title: '已兑期次', width: 90, align: 'right', render: (_v, x) => `${x.rt.settledPeriods.length} / ${periodBoard(lc, x.s, today).length}` },
              { title: '已兑现 / 预算占用（元）', width: 210, align: 'right', render: (_v, x) => <span><Money v={x.rt.settled} strong /> / {yuan(x.rt.occupied)}</span> },
            ]} />
        </> },
        { key: 'batch', label: `发放批次（${batches.length}）`, children: <>
          {pendGroups.map(({ key, list }) => { const ch = list[0].channel; const mineToPush = can('settle.push') && list.some((d) => canOperate(user, d.orgId, d.channel)); return <Alert key={key} style={{ marginBottom: 12 }} type="info" showIcon
            title={`${orgName(list[0].orgId)}｜${ch}渠道｜${month} 发放：待推送 ${list.length} 张已审定单据（${pendingPaySum(list).countText}），实发净额 ${yuan(sumMoney(list.map(netOf)))} 元`}
            description={<div>{list.map((d) => <div key={d.id} style={{ fontSize: 13 }}><DocTypeTag type={d.type} />　<DocLink doc={d} />　{d.title}　<b>{d.type === 'clawback' ? '−' : ''}{yuan(d.type === 'settle' ? settlePay(d) : d.amount)}</b> 元</div>)}<div className="muted" style={{ marginTop: 4 }}>发放批次按机构、渠道、发放月份合批；同一工号在多张单据中的金额合并为一笔推送佣金系统，扣佣追回在同批内扣减。推送后完成预算兑现核销与预提冲销。{!can('settle.push') && '发放批次由本机构财务审核岗推送。'}</div></div>}
            action={<Space orientation="vertical" size={6}><Button onClick={() => setPreview({ title: `合批预览：${orgName(list[0].orgId)}｜${ch}渠道｜${month}`, docs: list })}>合批预览</Button>{mineToPush && <Button type="primary" onClick={() => push(list)}>推送佣金系统</Button>}</Space>} />; })}
          <Table size="middle" rowKey="id" dataSource={batches} pagination={{ pageSize: 10, hideOnSinglePage: true }} locale={{ emptyText: '暂无发放批次' }}
            columns={[
              { title: '批次号', width: 130, render: (_v, b) => <a onClick={() => setSp({ tab: 'batch', batch: b.id })}>{b.no}</a> },
              { title: '发放月份', width: 95, dataIndex: 'month' },
              { title: '机构｜渠道', width: 160, render: (_v, b) => `${orgName(b.orgId)}｜${b.channel}` },
              { title: '单据数', width: 75, align: 'right', render: (_v, b) => b.docIds.length },
              { title: '人数（按工号合并）', width: 150, align: 'right', render: (_v, b) => b.people.toLocaleString() },
              { title: '推送金额（元）', width: 140, align: 'right', render: (_v, b) => <Money v={b.amount} strong /> },
              { title: '推送', render: (_v, b) => `${b.by}　${b.time.slice(0, 16)}` },
              { title: '回执状态', width: 100, render: (_v, b) => { const st = batchState(lc, b); return <Tag color={BATCH_COLOR[st]} style={{ marginInlineEnd: 0 }}>{st}</Tag>; } },
              { title: '操作', width: 110, render: (_v, b) => <a onClick={() => setSp({ tab: 'batch', batch: b.id })}>{batchState(lc, b) === '已回执' ? '查看明细' : can('settle.push') && canOperate(user, b.orgId) ? '办理回执' : '查看明细'}</a> },
            ]} />
          <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '8px 0 0' }}>向佣金系统推送的是按人合计金额，推送前校验合并后总额与各单实发净额合计一致，不一致不能推送；方案、人员、保单明细留存本系统，可在批次明细中按工号展开。佣金系统反馈接收失败的批次只标记状态并转人工处理。</Typography.Paragraph>
        </> },
        { key: 'claw', label: `追回冲销（${claws.length}）`, children: <>
          <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 8 }}>追回冲销为独立单据，挂原方案、原兑现单与原保单。扣佣随下一发放批次扣回，追款线下收回后登记到账，下期抵扣在该方案后续期次兑现单中抵减实发金额。</Typography.Paragraph>
          <Table size="middle" rowKey="id" dataSource={claws} pagination={{ pageSize: 12, hideOnSinglePage: true }} locale={{ emptyText: '暂无追回冲销' }}
            columns={[
              { title: '单据编号', width: 135, render: (_v, d) => <DocLink doc={d} /> },
              { title: '原方案', render: (_v, d) => <SchemeLink s={sOf(d.schemeIds[0])} tab="settle" /> },
              { title: '原兑现单', width: 128, render: (_v, d) => <DocLink doc={clawSourceDoc(lc, d)} /> },
              { title: '原因分类', width: 86, render: (_v, d) => [...new Set((d.payload.clawRows ?? []).map((r) => r.reason).filter(Boolean))].join('、') || '—' },
              { title: '人员 / 保单', width: 100, render: (_v, d) => { const r = d.payload.clawRows ?? []; return `${new Set(r.map((x) => x.agentCode)).size} 人 / ${r.filter((x) => x.policyNo).length} 单`; } },
              { title: '追回方式', width: 82, render: (_v, d) => d.payload.method },
              { title: '追回金额（元）', width: 120, align: 'right', render: (_v, d) => <Money v={d.amount} strong /> },
              { title: '审批', width: 84, render: (_v, d) => <DocStatusTag status={d.status} /> },
              { title: '处理进度', width: 190, render: (_v, d) => { const g = clawProgress(lc, d); return <Tag color={g.color} style={{ marginInlineEnd: 0 }}>{g.text}</Tag>; } },
            ]} />
        </> },
      ]} />

      <ClawbackModal open={clawOpen} onClose={() => setClawOpen(false)} />
      <BatchDrawer batch={openBatch} onClose={() => setSp({ tab: 'batch' }, { replace: true })} />
      <BatchDrawer docs={preview?.docs} title={preview?.title} onClose={() => setPreview(null)} />
    </div>
  );
}
