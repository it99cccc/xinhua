/** 工作台：按岗位呈现待办、到期提醒、消息通知、在期方案进度与预算执行；全部内容限当前登录身份的数据范围与权限 */
import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, Empty, Flex, Segmented, Space, Table, Tabs, Tag, Tooltip, Typography } from 'antd';
import { AuditOutlined, BookOutlined, CopyOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons';
import { useStore } from '@/store';
import { useAct, useLC } from '@/store/lifecycle';
import { PageHeader, SchemeStatusTag } from '@/components/common';
import { DocTypeTag, Kpi, RateBar, Section } from '@/components/lc';
import { alertsOf, todosOf, type Todo } from '@/utils/insight';
import { accrualState } from '@/utils/engine';
import { ROLE_NAME, canOperate, orgLevel, pct, poolName, poolsFor, yuan } from '@/utils/lc';
import { fmtRate, fmtWan, poolRows, scopeOrgOf, scopePools, sumPools, type ScopeMode } from '@/utils/analysis';
import { canPage, seeDoc } from '@/utils/guard';
import { draftConfigLink } from '@/utils/planCenter';
import { isPendingPay, payNetOf, pendingPaySum } from '@/utils/settleView';
import { REMINDER_KINDS, REMIND_AHEAD, TODO_HINT, groupTodos, markNoticesRead, progressRows, remindersOf, todoBiz, todoName, type ReminderKind } from '@/utils/workbench';
import { channelDisplayName } from '@/utils/labels';
import { orgName, subCategoryLabel } from '@/mock/library';
import type { Scheme } from '@/types/scheme';

const KIND_COLOR: Record<Todo['kind'], string> = { 待审批: 'blue', 待提交: 'gold', 已退回: 'red', 待发起: 'cyan', 待推送: 'purple', 待办理: 'geekblue' };
const REMIND_COLOR: Record<ReminderKind, string> = { 兑现到期: 'cyan', 待评价: 'purple', 审批超时: 'red', 方案到期: 'gold' };
const STAGES: { title: string; of: Scheme['status'][]; hint: string; archive?: boolean }[] = [
  { title: '方案配置', of: ['draft'], hint: '完善草稿与配置检查' },
  { title: '立项审批', of: ['reviewing'], hint: '待审批' },
  { title: '发布执行', of: ['approved', 'running'], hint: '发布与过程监控' },
  { title: '兑现中', of: ['settling'], hint: '分期兑现，核销预提' },
  { title: '待评价', of: ['settled'], hint: '已结清，结余已释放' },
  { title: '已评价归档', of: ['evaluated', 'terminated'], archive: true, hint: '效益指标已沉淀' },
];
const FOLD = 5;

/** 距到期天数的文字与颜色 */
const leftTag = (left: number) => (left < 0 ? <Tag color="red" style={{ marginInlineEnd: 0 }}>已逾期 {-left} 天</Tag> : left === 0 ? <Tag color="orange" style={{ marginInlineEnd: 0 }}>今日到期</Tag> : <Tag style={{ marginInlineEnd: 0 }}>剩 {left} 天</Tag>);

export default function Workbench() {
  const nav = useNavigate();
  const { lc, user, today, visible, can } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const todos = useMemo(() => todosOf(lc, schemes, user, today), [lc, schemes, user, today]);
  const alerts = useMemo(() => alertsOf(lc, schemes, user, today), [lc, schemes, user, today]);
  const role = user.role;
  const isHandler = role === 'handler';
  const isLead = role === 'deptHead' || role === 'leader';
  const isFin = role === 'finance' || role === 'budget';
  // 经办人关注本人办理范围内的方案，其他岗位关注数据范围内的方案
  const focus = useMemo(() => (isHandler ? visible.filter((s) => canOperate(user, s.basic.orgId, s.basic.channel)) : visible), [visible, user, isHandler]);
  const reminders = useMemo(() => remindersOf(lc, focus, user, today), [lc, focus, user, today]);
  const progress = useMemo(() => progressRows(lc, visible, alerts, today), [lc, visible, alerts, today]);

  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [remKind, setRemKind] = useState<string>('全部');
  const [unreadOnly, setUnreadOnly] = useState(true);
  const [noticeAll, setNoticeAll] = useState(false);
  const [mineTab, setMineTab] = useState('draft');

  /* 预算口径：总公司、分公司可切换本级 / 全辖；中支使用所属分公司预算池 */
  const year = Number(today.slice(0, 4));
  const isSub = orgLevel(user.orgId) === '中支';
  const scopeOrg = scopeOrgOf(user);
  const [mode, setMode] = useState<ScopeMode>(isSub ? 'self' : 'all');
  const rows = useMemo(() => poolRows(lc, poolsFor(lc, user).filter((p) => p.year === year)), [lc, user, year]);
  const scoped = scopePools(rows, scopeOrg, mode);
  const sum = sumPools(scoped);
  const showBudget = canPage(lc, user, 'budget');
  const scopeName = isSub ? `所属${orgName(scopeOrg)}` : mode === 'all' ? '全辖' : '本级';
  const low = lc.settings.alert.poolLow;
  // 余额预警含已划拨额度的以后年度预算池（跨年度占用的方案占用次年额度）
  const nextRows = useMemo(() => poolRows(lc, poolsFor(lc, user).filter((p) => p.year > year)), [lc, user, year]);
  const poolTable = [...scoped, ...scopePools(nextRows, scopeOrg, mode)].filter((x) => x.b.total > 0).sort((a, b) => a.b.available / a.b.total - b.b.available / b.b.total);
  const lowPools = poolTable.filter((x) => x.b.available / x.b.total < low);

  /* 各岗位的数字 */
  const approving = todos.filter((t) => t.kind === '待审批');
  const overtime = reminders.filter((r) => r.kind === '审批超时');
  const myOvertime = overtime.filter((r) => approving.some((t) => t.link === r.link));
  const myDrafts = focus.filter((s) => s.status === 'draft');
  const myDocs = lc.docs.filter((d) => d.createdBy === user.id && d.status === 'approving');
  const dueSettle = todos.filter((t) => t.kind === '待发起' && todoBiz(t) === '兑现');
  const dueEval = todos.filter((t) => t.kind === '待发起' && todoBiz(t) === '评价');
  const dueAccrual = todos.filter((t) => t.kind === '待发起' && todoBiz(t) === '预提');
  // 待推送发放与兑现中心同一口径：实发净额 = 兑现实发 − 追回冲销
  const payDocs = lc.docs.filter((d) => isPendingPay(d) && canOperate(user, d.orgId, d.channel));
  const paySum = pendingPaySum(payDocs);
  const waitBatches = lc.batches.filter((b) => b.status === '已推送' && canOperate(user, b.orgId));
  const live = visible.filter((s) => ['running', 'settling'].includes(s.status));
  const ledgerLive = live.filter((s) => lc.runtimes.find((r) => r.schemeId === s.id)?.kind === 'ledger').length;
  const highAlerts = alerts.filter((a) => a.level === 'high').length;
  const toMonitor = canPage(lc, user, 'monitor') ? () => nav('/monitor?tab=alert') : undefined;

  /* 预提与发放：按渠道列出预提办理进度 */
  const channels = [...new Set(visible.filter((s) => canOperate(user, s.basic.orgId, s.basic.channel) && lc.runtimes.some((r) => r.schemeId === s.id && (r.accrued > 0 || ['running', 'settling'].includes(s.status)))).map((s) => s.basic.channel))];
  const accruals = channels.map((ch) => ({ ch, ...accrualState(lc, schemes, user, ch, today), n: visible.filter((s) => s.basic.channel === ch && ['running', 'settling'].includes(s.status)).length }));

  const notices = lc.notices.filter((n) => n.to === user.id);
  const unread = notices.filter((n) => !n.read);
  const noticeList = unreadOnly ? unread : notices;
  const readOne = (id: string, link: string) => { act((c) => markNoticesRead(c, [id])); nav(link); };

  const kpis: ReactNode = isHandler ? <>
    <Kpi label="我的待办" value={todos.length} unit="项" hint={`已退回 ${todos.filter((t) => t.kind === '已退回').length} 项，待提交 ${todos.filter((t) => t.kind === '待提交').length} 项`} color={todos.length ? '#1d4ed8' : undefined} />
    <Kpi label="可办理的草稿" value={myDrafts.length} unit="个" hint="尚未提交立项的子方案" onClick={() => nav('/plans?view=sub&status=draft')} />
    <Kpi label="我发起的在审单据" value={myDocs.length} unit="张" hint={myDocs.length ? `含立项、变更、兑现、追回、评价等各类单据；停留超时 ${myDocs.filter((d) => overtime.some((r) => r.link === `/docs/${d.id}`)).length} 张` : '含立项、变更、兑现、追回、评价等各类单据'} onClick={() => nav('/approvals?tab=mine&status=approving')} />
    <Kpi label="待发起兑现" value={dueSettle.length} unit="期" hint="统计期已结束、尚未生成兑现单" color={dueSettle.length ? '#d97706' : undefined} onClick={() => setMineTab('settle')} />
    <Kpi label="待评价" value={dueEval.length} unit="个" hint="已结清或已终止、尚未评价" onClick={() => setMineTab('eval')} />
    <Kpi label="预警" value={alerts.length} unit="项" color={highAlerts ? '#dc2626' : undefined} hint={`高风险 ${highAlerts} 项`} onClick={toMonitor} />
  </> : isFin ? <>
    <Kpi label="待我审批" value={approving.length} unit="张" hint={`其中停留超时 ${myOvertime.length} 张`} color={approving.length ? '#1d4ed8' : undefined} onClick={() => nav('/approvals?tab=todo')} />
    <Kpi label={role === 'finance' ? '待预提' : '在办预提'} value={role === 'finance' ? dueAccrual.length : accruals.filter((a) => a.busy).length} unit={role === 'finance' ? '个渠道' : '张'} hint={accruals.length ? `预提余额 ${fmtWan(accruals.reduce((a, x) => a + x.balance, 0))} 万元` : '无在期方案'} onClick={canPage(lc, user, 'accrual') ? () => nav('/accrual') : undefined} />
    <Kpi label="待推送发放" value={payDocs.length} unit="张" hint={`${payDocs.length ? `${paySum.countText}；` : ''}实发净额 ${fmtWan(paySum.net)} 万元${paySum.claws ? `（兑现 ${fmtWan(paySum.pay)} − 追回 ${fmtWan(paySum.claw)}）` : ''}；待回执批次 ${waitBatches.length} 个`} onClick={canPage(lc, user, 'settlement') ? () => nav('/settlement?tab=batch') : undefined} />
    <Kpi label={`可用余额（${scopeName}）`} value={fmtWan(sum.available)} unit="万元" hint={`额度 ${fmtWan(sum.total)} 万元，预占 ${fmtWan(sum.reserved)} 万元`} onClick={() => nav('/budget')} />
    <Kpi label="余额不足的预算池" value={lowPools.length} unit="个" hint={`可用余额低于额度的 ${pct(low, 0)}${lowPools.some((x) => x.p.year !== year) ? `；含 ${[...new Set(lowPools.filter((x) => x.p.year !== year).map((x) => x.p.year))].join('、')} 年度预算池` : ''}`} color={lowPools.length ? '#dc2626' : undefined} onClick={() => nav(lowPools.length && lowPools.every((x) => x.p.year !== year) ? `/budget?year=${lowPools[0].p.year}` : '/budget')} />
    <Kpi label="预警" value={alerts.length} unit="项" color={highAlerts ? '#dc2626' : undefined} hint={`高风险 ${highAlerts} 项`} onClick={toMonitor} />
  </> : <>
    {isLead && <Kpi label="待我审批" value={approving.length} unit="张" hint={`其中停留超时 ${myOvertime.length} 张`} color={approving.length ? '#1d4ed8' : undefined} onClick={() => nav('/approvals?tab=todo')} />}
    <Kpi label="在审单据" value={lc.docs.filter((d) => d.status === 'approving' && seeDoc(lc, user, d)).length} unit="张" hint={`停留超时 ${overtime.length} 张`} onClick={() => nav('/approvals?tab=all&status=approving')} />
    <Kpi label="在期方案" value={live.length} unit="个" hint={`管辖范围内子方案共 ${visible.length} 个`} onClick={canPage(lc, user, 'monitor') ? () => nav('/monitor') : undefined} />
    {showBudget && <Kpi label={`预算占用（${scopeName}）`} value={fmtWan(sum.occupied)} unit="万元" hint={`占额度 ${fmtRate(sum.occupied, sum.total)}，已兑现净额 ${fmtWan(sum.settled)} 万元`} onClick={() => nav('/budget')} />}
    {showBudget && <Kpi label={`可用余额（${scopeName}）`} value={fmtWan(sum.available)} unit="万元" hint={`额度 ${fmtWan(sum.total)} 万元，预占 ${fmtWan(sum.reserved)} 万元`} onClick={() => nav('/budget')} />}
    <Kpi label="预警" value={alerts.length} unit="项" color={highAlerts ? '#dc2626' : undefined} hint={`高风险 ${highAlerts} 项`} onClick={toMonitor} />
  </>;

  const schemeRow = (s: Scheme, right: ReactNode, link: string) => (
    <div key={s.id} className="todo-row" onClick={() => nav(link)}>
      <div style={{ flex: 1, minWidth: 0 }}><div className="todo-title" style={{ fontSize: 13 }}>{s.basic.name || '（未命名）'}</div><div className="muted">{subCategoryLabel(s.basic.subCategory)}　{s.basic.periodStart ?? '—'} 至 {s.basic.periodEnd ?? '—'}</div></div>
      <span style={{ flex: 'none' }}>{right}</span>
    </div>
  );
  const todoRows = (list: Todo[], empty: string) => (list.length ? list.map((t) => (
    <div key={t.key} className="todo-row" onClick={() => nav(t.link)}>
      <div style={{ flex: 1, minWidth: 0 }}><div className="todo-title" style={{ fontSize: 13 }}>{todoName(t)}</div><div className="muted">{t.desc}</div></div>
      <a style={{ flex: 'none' }}>办理</a>
    </div>
  )) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={empty} />);

  const minePanel = (
    <Section title="我的方案" extra={<a onClick={() => nav('/plans')}>进入方案中心 <RightOutlined /></a>}>
      <Tabs size="small" activeKey={mineTab} onChange={setMineTab} items={[
        { key: 'draft', label: `草稿（${myDrafts.length}）`, children: <>
          {myDrafts.length ? myDrafts.slice(0, 6).map((s) => schemeRow(s, can('plan.edit') ? <a>继续配置</a> : <a>查看档案</a>, can('plan.edit') ? draftConfigLink(s.id, lc.runtimes.find((r) => r.schemeId === s.id)) : `/archive/${s.id}`)) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有草稿" />}
          {myDrafts.length > 6 && <div style={{ paddingTop: 8 }}><a onClick={() => nav('/plans?view=sub&status=draft')}>查看全部 {myDrafts.length} 个草稿</a></div>}
        </> },
        { key: 'doc', label: `在审（${myDocs.length}）`, children: myDocs.length ? myDocs.map((d) => {
          const cur = d.steps.find((x) => x.status === 'current'); const r = overtime.find((x) => x.link === `/docs/${d.id}`);
          return (
            <div key={d.id} className="todo-row" onClick={() => nav(`/docs/${d.id}`)}>
              <DocTypeTag type={d.type} />
              <div style={{ flex: 1, minWidth: 0 }}><div className="todo-title" style={{ fontSize: 13 }}>{d.title}</div><div className="muted">{d.no}　金额 {yuan(d.amount)} 元　当前环节：{cur?.name ?? '—'}</div></div>
              {r && <Tag color="red" style={{ marginInlineEnd: 0, flex: 'none' }}>超时 {-r.left} 天</Tag>}
            </div>
          );
        }) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有在审单据" /> },
        { key: 'settle', label: `待发起兑现（${dueSettle.length}）`, children: todoRows(dueSettle, '没有到期待兑现的期次') },
        { key: 'eval', label: `待评价（${dueEval.length}）`, children: todoRows(dueEval, '没有待评价的方案') },
      ]} />
    </Section>
  );

  const progressPanel = (
    <Section title={`在期方案进度与预警（${progress.length}）`} extra={canPage(lc, user, 'monitor') && <a onClick={() => nav('/monitor')}>执行监控 <RightOutlined /></a>}>
      <Table size="small" rowKey={(r) => r.s.id} dataSource={progress} pagination={{ pageSize: 6, hideOnSinglePage: true, size: 'small' }} locale={{ emptyText: '当前没有在期方案' }}
        onRow={(r) => ({ onClick: () => nav(`/archive/${r.s.id}?tab=exec`), style: { cursor: 'pointer' } })}
        columns={[
          { title: '子方案', render: (_v, r) => <div><div style={{ fontWeight: 500 }}>{r.s.basic.name}</div><div className="muted">{orgName(r.s.basic.orgId)}｜{channelDisplayName(r.s.basic.channel)}　至 {r.s.basic.periodEnd}</div></div> },
          { title: '状态', width: 76, render: (_v, r) => <SchemeStatusTag status={r.s.status} /> },
          { title: '投入进度', width: 112, render: (_v, r) => <Flex gap={6} align="center"><div style={{ flex: 1 }}><RateBar value={r.exec.costRate} mark={r.exec.timeRate} color={r.exec.costRate - r.exec.timeRate > lc.settings.alert.costAhead ? '#dc2626' : '#1d4ed8'} /></div><span style={{ width: 44, textAlign: 'right', fontSize: 12 }}>{pct(r.exec.costRate, 0)}</span></Flex> },
          { title: '目标达成', width: 112, render: (_v, r) => (r.exec.targetRate == null ? <span className="muted">未设目标</span> : <Flex gap={6} align="center"><div style={{ flex: 1 }}><RateBar value={r.exec.targetRate} mark={r.exec.timeRate} color={r.exec.timeRate - r.exec.targetRate > lc.settings.alert.targetLag ? '#d97706' : '#059669'} /></div><span style={{ width: 44, textAlign: 'right', fontSize: 12 }}>{pct(r.exec.targetRate, 0)}</span></Flex>) },
          { title: '已兑现 / 现行预算（万元）', width: 150, align: 'right', render: (_v, r) => <span style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}><b>{fmtWan(r.settled)}</b> / {fmtWan(r.estimate)}</span> },
          { title: '预警', width: 112, render: (_v, r) => (r.alerts.length ? <Space size={4} wrap>{r.alerts.map((a) => <Tooltip key={a.key} title={a.desc}><Tag color={a.level === 'high' ? 'red' : 'orange'} style={{ marginInlineEnd: 0 }}>{a.title.replace(/^全期应兑预计/, '应兑预计')}</Tag></Tooltip>)}</Space> : <span className="muted">正常</span>) },
        ]} />
      <div className="muted" style={{ marginTop: 6 }}>进度条上的竖线为时间进度；投入进度 = 累计应兑 / 现行预算。{ledgerLive > 0 && `在期方案共 ${live.length} 个，本表不含 ${ledgerLive} 个台账登记型方案（兑现时按导入清单结算，不计算进度）。`}</div>
    </Section>
  );

  const budgetPanel = showBudget && (
    <Section title={`预算执行（${scopeName}）`} extra={<Space>
      {!isSub && <Segmented size="small" value={mode} onChange={(v) => setMode(v as ScopeMode)} options={[{ value: 'all', label: '全辖' }, { value: 'self', label: '本级' }]} />}
      <a onClick={() => nav('/budget')}>预算池 <RightOutlined /></a>
    </Space>}>
      <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, marginBottom: 8 }}>
        {isSub ? `中支使用所属分公司（${orgName(scopeOrg)}）预算池。` : mode === 'all' ? '全辖口径：本级与下辖机构各预算池合计，已下拨下级的额度只计算一次。' : '本级口径：仅本级预算池，不含已下拨下级的额度。'}
        {year} 年度额度 {fmtWan(sum.total)} 万元，已占用 {fmtWan(sum.occupied)} 万元（{fmtRate(sum.occupied, sum.total)}），已兑现净额 {fmtWan(sum.settled)} 万元，可用余额 {fmtWan(sum.available)} 万元。
      </Typography.Paragraph>
      <Table size="small" rowKey={(x) => x.p.id} dataSource={poolTable} pagination={{ pageSize: 6, hideOnSinglePage: true, size: 'small' }} locale={{ emptyText: '尚无已划拨额度的预算池' }}
        onRow={(x) => ({ onClick: () => nav(`/budget/pools/${x.p.id}`), style: { cursor: 'pointer' } })}
        columns={[
          { title: '预算池', render: (_v, x) => poolName(x.p) },
          { title: '额度（万元）', width: 104, align: 'right', render: (_v, x) => fmtWan(x.b.total) },
          { title: '占用与预占', width: 130, render: (_v, x) => <Flex gap={6} align="center"><div style={{ flex: 1 }}><RateBar value={(x.b.occupied + x.b.reserved) / x.b.total} color={x.b.available / x.b.total < low ? '#dc2626' : '#1d4ed8'} /></div><span style={{ width: 44, textAlign: 'right', fontSize: 12 }}>{pct((x.b.occupied + x.b.reserved) / x.b.total, 0)}</span></Flex> },
          { title: '已兑现（万元）', width: 114, align: 'right', render: (_v, x) => fmtWan(x.b.settled) },
          { title: '可用余额（万元）', width: 126, align: 'right', render: (_v, x) => <span style={{ color: x.b.available / x.b.total < low ? '#dc2626' : undefined, fontWeight: x.b.available / x.b.total < low ? 600 : undefined }}>{fmtWan(x.b.available)}</span> },
          { title: '余额预警', width: 88, render: (_v, x) => (x.b.available / x.b.total < low ? <Tag color="red" style={{ marginInlineEnd: 0 }}>余额不足</Tag> : <span className="muted">正常</span>) },
        ]} />
    </Section>
  );

  const financePanel = (
    <Section title="预提与发放">
      <div className="half-col">
        <div>
          <Flex justify="space-between" style={{ marginBottom: 4 }}><b style={{ fontSize: 13 }}>月度预提</b>{canPage(lc, user, 'accrual') && <a onClick={() => nav('/accrual')}>月度预提 <RightOutlined /></a>}</Flex>
          {accruals.length ? accruals.map((a) => (
            <div key={a.ch} className="todo-row" style={{ cursor: canPage(lc, user, 'accrual') ? 'pointer' : 'default' }} onClick={() => canPage(lc, user, 'accrual') && nav('/accrual')}>
              <div style={{ flex: 1, minWidth: 0 }}><div className="todo-title" style={{ fontSize: 13 }}>{channelDisplayName(a.ch)}渠道　在期方案 {a.n} 个</div><div className="muted">最近已预提 {a.last ?? '—'}　预提余额 {yuan(a.balance)} 元</div></div>
              {a.busy ? <Tag color="processing" style={{ marginInlineEnd: 0, flex: 'none' }}>{a.busy.payload.month} 办理中</Tag> : a.next ? <Tag color="warning" style={{ marginInlineEnd: 0, flex: 'none' }}>{a.next} 待预提</Tag> : <Tag color="success" style={{ marginInlineEnd: 0, flex: 'none' }}>已预提至当月</Tag>}
            </div>
          )) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有需预提的在期方案" />}
        </div>
        <div>
          <Flex justify="space-between" style={{ marginBottom: 4 }}><b style={{ fontSize: 13 }}>发放批次</b>{canPage(lc, user, 'settlement') && <a onClick={() => nav('/settlement?tab=batch')}>兑现中心 <RightOutlined /></a>}</Flex>
          {payDocs.map((d) => (
            <div key={d.id} className="todo-row" onClick={() => nav(`/docs/${d.id}`)}>
              <DocTypeTag type={d.type} />
              <div style={{ flex: 1, minWidth: 0 }}><div className="todo-title" style={{ fontSize: 13 }}>{d.title}</div><div className="muted">{d.no}　{d.type === 'clawback' ? `同批扣减 −${yuan(d.amount)}` : `实发 ${yuan(payNetOf(d))}`} 元　已审定</div></div>
              <Tag color="purple" style={{ marginInlineEnd: 0, flex: 'none' }}>待推送</Tag>
            </div>
          ))}
          {waitBatches.map((b) => (
            <div key={b.id} className="todo-row" onClick={() => nav('/settlement?tab=batch')}>
              <div style={{ flex: 1, minWidth: 0 }}><div className="todo-title" style={{ fontSize: 13 }}>发放批次 {b.no}</div><div className="muted">{b.people} 人　{yuan(b.amount)} 元　{b.time} 推送</div></div>
              <Tag color="geekblue" style={{ marginInlineEnd: 0, flex: 'none' }}>待回执</Tag>
            </div>
          ))}
          {!payDocs.length && !waitBatches.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有待推送或待回执的发放" />}
        </div>
      </div>
    </Section>
  );

  const groups = groupTodos(todos);
  const remShown = reminders.filter((r) => remKind === '全部' || r.kind === remKind);
  const remKinds = ['全部', ...REMINDER_KINDS.filter((k) => reminders.some((r) => r.kind === k))];

  return (
    <div className="page">
      <PageHeader title="工作台" desc={`${user.name}　${orgName(user.orgId)} · ${ROLE_NAME[user.role]}　${user.dept}　业务日期 ${today}`}
        extra={<>
          {can('plan.edit') && <Button type="primary" icon={<PlusOutlined />} onClick={() => nav('/plans?new=1')}>新建主方案</Button>}
          {can('plan.edit') && <Button icon={<CopyOutlined />} onClick={() => nav('/plans?copy=1')}>复制历史方案</Button>}
          {canPage(lc, user, 'evaluation') && <Button icon={<BookOutlined />} onClick={() => nav('/scheme-library')}>从方案库引用</Button>}
          {can('approve') && <Button icon={<AuditOutlined />} onClick={() => nav('/approvals?tab=todo')}>审批中心</Button>}
        </>} />
      <div className="kpi-grid">{kpis}</div>

      <Section title="业务流转总览" extra={<a onClick={() => nav('/plans')}>进入方案中心 <RightOutlined /></a>}>
        <div className="chain">
          {STAGES.map((st, i) => {
            const n = visible.filter((s) => st.of.includes(s.status)).length;
            return (
              <div key={st.title} style={{ display: 'contents' }}>
                {i > 0 && <span className="chain-arrow"><RightOutlined /></span>}
                <div className="chain-node" style={{ cursor: 'pointer' }} onClick={() => nav(st.archive ? '/plans?view=archive' : `/plans?view=sub&status=${st.of.join(',')}`)}>
                  <div style={{ color: '#6b7280' }}>{st.title}</div>
                  <div style={{ fontSize: 20, fontWeight: 600, color: n ? '#111827' : '#c0c4cc' }}>{n}<span className="kpi-unit">个子方案</span></div>
                  <div className="muted">{st.hint}</div>
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <div className="two-col">
        <div>
          <Section title={`我的待办（${todos.length}）`} extra={can('approve') && <a onClick={() => nav('/approvals?tab=todo')}>审批中心 <RightOutlined /></a>}>
            {groups.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无待办" /> : groups.map((g) => {
              const all = open[g.kind] || g.items.length <= FOLD;
              return (
                <div key={g.kind} style={{ marginBottom: 10 }}>
                  <Flex gap={8} align="center" style={{ padding: '4px 0', borderBottom: '1px solid #eef0f3' }}>
                    <Tag color={KIND_COLOR[g.kind]} style={{ marginInlineEnd: 0 }}>{g.kind}</Tag><b>{g.items.length}</b><span className="muted">{TODO_HINT[g.kind]}</span>
                  </Flex>
                  {(all ? g.items : g.items.slice(0, FOLD)).map((t) => (
                    <div key={t.key} className="todo-row" onClick={() => nav(t.link)}>
                      {todoBiz(t) && <Tag variant="filled" style={{ marginInlineEnd: 0, flex: 'none' }}>{todoBiz(t)}</Tag>}
                      <div style={{ flex: 1, minWidth: 0 }}><div className="todo-title">{todoName(t)}</div><div className="muted">{t.desc}</div></div>
                      <span className="muted" style={{ flex: 'none' }}>{t.time?.slice(0, 10)}</span>
                      <a style={{ flex: 'none' }}>办理</a>
                    </div>
                  ))}
                  {g.items.length > FOLD && <a style={{ fontSize: 12.5 }} onClick={() => setOpen((x) => ({ ...x, [g.kind]: !all }))}>{all ? '收起' : `展开其余 ${g.items.length - FOLD} 项`}</a>}
                </div>
              );
            })}
          </Section>
          {isHandler && minePanel}
          {!isHandler && progressPanel}
          {isFin && financePanel}
          {!isHandler && budgetPanel}
        </div>
        <div>
          <Section title={`到期提醒（${reminders.length}）`} extra={remKinds.length > 2 && <Segmented size="small" value={remKind} onChange={(v) => setRemKind(String(v))} options={remKinds} />}>
            {remShown.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无到期事项" /> : (open.rem ? remShown : remShown.slice(0, 6)).map((r) => (
              <div key={r.key} className="todo-row" onClick={() => nav(r.link)}>
                <Tag color={REMIND_COLOR[r.kind]} style={{ marginInlineEnd: 0, flex: 'none' }}>{r.kind}</Tag>
                <div style={{ flex: 1, minWidth: 0 }}><div className="todo-title" style={{ fontSize: 13 }}>{r.title}</div><div className="muted">{r.desc}</div></div>
                <span style={{ flex: 'none' }}>{leftTag(r.left)}</span>
              </div>
            ))}
            {remShown.length > 6 && <a style={{ fontSize: 12.5 }} onClick={() => setOpen((x) => ({ ...x, rem: !x.rem }))}>{open.rem ? '收起' : `展开其余 ${remShown.length - 6} 项`}</a>}
            <div className="muted" style={{ marginTop: 6 }}>兑现期次与方案到期提前 {REMIND_AHEAD} 天提醒；评价时限为结清或终止后 {lc.settings.alert.evalDays} 天，审批时限为每环节 {lc.settings.alert.approvalDays} 天。</div>
          </Section>
          {isHandler && (
            <Section title={`预警（${alerts.length}）`} extra={toMonitor && <a onClick={toMonitor}>全部</a>}>
              {alerts.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无预警" /> : alerts.slice(0, 5).map((a) => (
                <div key={a.key} className="todo-row" onClick={() => nav(a.link)}>
                  <Tag color={a.level === 'high' ? 'red' : 'orange'} style={{ marginInlineEnd: 0, flex: 'none' }}>{a.kind}</Tag>
                  <div style={{ flex: 1, minWidth: 0 }}><div className="todo-title" style={{ fontSize: 13 }}>{a.title}</div><div className="muted">{a.desc}</div></div>
                </div>
              ))}
            </Section>
          )}
          <Section title={<Space size={6}>消息通知<Badge count={unread.length} size="small" /></Space>} extra={<Space>
            <Segmented size="small" value={unreadOnly ? 'unread' : 'all'} onChange={(v) => { setUnreadOnly(v === 'unread'); setNoticeAll(false); }} options={[{ value: 'unread', label: `未读 ${unread.length}` }, { value: 'all', label: `全部 ${notices.length}` }]} />
            {unread.length > 0 && <a onClick={() => act((c) => markNoticesRead(c), '已全部标为已读')}>全部已读</a>}
          </Space>}>
            {noticeList.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={unreadOnly ? '没有未读消息' : '暂无消息'} /> : (noticeAll ? noticeList.slice(0, 30) : noticeList.slice(0, 6)).map((n) => (
              <div key={n.id} className="todo-row" onClick={() => readOne(n.id, n.link)}>
                <span style={{ flex: 'none', width: 8, paddingTop: 2 }}>{!n.read && <Badge status="processing" />}</span>
                <div style={{ flex: 1, minWidth: 0 }}><div className="todo-title" style={{ fontSize: 13, fontWeight: n.read ? 400 : 500, color: n.read ? '#6b7280' : undefined }}>{n.text}</div><div className="muted">{n.time}</div></div>
                {!n.read && <a style={{ flex: 'none', fontSize: 12.5 }} onClick={(e) => { e.stopPropagation(); act((c) => markNoticesRead(c, [n.id])); }}>标为已读</a>}
              </div>
            ))}
            {noticeList.length > 6 && <a style={{ fontSize: 12.5 }} onClick={() => setNoticeAll((x) => !x)}>{noticeAll ? '收起' : `展开更多（共 ${noticeList.length} 条${noticeList.length > 30 ? '，显示最近 30 条' : ''}）`}</a>}
          </Section>
        </div>
      </div>
    </div>
  );
}
