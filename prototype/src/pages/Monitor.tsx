import dayjs from 'dayjs';
import { executionRule } from '@/utils/executionRules';
import { AccrualTasks, PublicationPanel } from './monitor/ExecutionPanels';
import { executionHref, patchParams } from '@/utils/executionNavigation';
import { executionAt, executionDate, executionScheme } from '@/utils/executionView';
/**
 * 执行监控：在期方案的时间进度、投入进度、目标达成对照；子方案明细表与父方案汇总表；
 * 按机构（到四级机构）、方案大类、预算科目汇总；预警事项、处置记录与预警规则。子方案执行看板见 monitor/SchemeBoard.tsx。
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Card, Checkbox, DatePicker, Drawer, Flex, Segmented, Select, Space, Table, Tabs, Tag, Tooltip, Typography } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { useLC } from '@/store/lifecycle';
import { useStore } from '@/store';
import { PageHeader, SchemeStatusTag } from '@/components/common';
import { Kpi, RateBar } from '@/components/lc';
import { DrillTable, type DrillPath } from '@/components/drill';
import { costAt, dayNum, execOf, inOrg, orgLevel, pct, type Exec } from '@/utils/lc';
import { ANALYSIS_STATUS, facts, fmtRate, fmtWan, scopeFacts, type Fact, type Dim } from '@/utils/analysis';
import { pickTab } from '@/utils/form';
import { SCHEME_STATUS_TEXT } from '@/utils/describe';
import { channelDisplayName } from '@/utils/labels';
import { alertViews, boardOf, orgTree, toCsv, type OrgNode } from '@/utils/monitor';
import { categories, flatOrgs, orgName } from '@/mock/library';
import type { Scheme } from '@/types/scheme';
import type { Master, Runtime } from '@/types/lifecycle';
import { download } from './monitor/SchemeBoard';
import { AlertList, AlertLog, HandleDrawer, RuleList } from './monitor/AlertCenter';

const TABS = ['exec', 'master', 'org', 'alert', 'log', 'rule', 'publish', 'accrual'] as const;
type View = 'org' | 'category' | 'subject';
type Status = Scheme['status'];
const IN_TERM: Status[] = ['running', 'settling'];
const num: React.CSSProperties = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
/** 金额列：万元，两位小数 */
const Amt = ({ v, strong, color }: { v: number | null | undefined; strong?: boolean; color?: string }) => <span style={{ ...num, fontWeight: strong ? 600 : undefined, color }}>{fmtWan(v)}</span>;
type Amounts = Pick<Fact, 'estimate' | 'occupied' | 'due' | 'settled'>;
interface Row { target: number | null; actual: number | null; targetRate: number | null; amounts: Amounts; s: Scheme; rt: Runtime; e: Exec; full: number; net: number; n: number; m?: Master }

export default function Monitor() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { lc: currentLc, user, today: currentDate, visible: latestVisible } = useLC();
  const today = executionDate(sp.get('asOf'), currentDate);
  const lc = useMemo(() => executionAt(currentLc, today, currentDate), [currentLc, today, currentDate]);
  const { schemes } = useStore();
  const visible = useMemo(() => today === currentDate ? latestVisible : latestVisible.map(s => executionScheme(s, schemes, lc.runtimes.find(r => r.schemeId === s.id))), [latestVisible, schemes, lc, today, currentDate]);
  const tab = pickTab(sp.get('tab'), TABS);
  const boardId = sp.get('scheme') ?? undefined;
  const mainTab = ['alert', 'log', 'rule'].includes(tab) ? 'alert' : ['publish', 'accrual'].includes(tab) ? tab : 'exec';
  const [preview, setPreview] = useState<string>();
  const jump = (id: string, section = 'p', rec?: string) => nav(executionHref(id, sp, section, rec));
  useEffect(() => { if (boardId) nav(executionHref(boardId, sp, sp.get('rec') ? 'r' : 'p', sp.get('rec') ?? undefined), { replace: true }); }, [boardId, sp, nav]);
  const recId = sp.get('rec') ?? undefined;
  const go = (patch: Record<string, string | undefined>, replace = false) => {
    const next = new URLSearchParams(sp);
    Object.entries(patch).forEach(([k, v]) => { if (v == null || (k === 'tab' && v === 'exec')) next.delete(k); else next.set(k, v); });
    setSp(next, { replace });
  };
  const setFilter = (key: string, value?: string) => setSp(prev => patchParams(prev, { [key]: value, page: undefined, drill: undefined }), { replace: true });
  const view = (sp.get('view') ?? 'org') as View, setView = (v: View) => setFilter('view', v);
  const org = sp.get('org') ?? undefined, setOrg = (v?: string) => setFilter('org', v);
  const channel = sp.get('channel') ?? undefined, setChannel = (v?: string) => setFilter('channel', v);
  const category = sp.get('category') ?? undefined, setCategory = (v?: string) => setFilter('category', v);
  const selected = (sp.get('status')?.split(',') ?? IN_TERM).filter(v => ANALYSIS_STATUS.includes(v as Status)) as Status[];
  const status = selected.length ? selected : IN_TERM, setStatus = (v: Status[]) => setFilter('status', v.join(','));
  const onlyAlert = sp.get('onlyAlert') === '1', setOnlyAlert = (v: boolean) => setFilter('onlyAlert', v ? '1' : undefined);
  useEffect(() => {
    const host = document.querySelector('.ant-layout-content');
    try { if (host) host.scrollTop = Number(sessionStorage.getItem('execution-monitor-scroll') ?? 0); } catch { /* unavailable storage */ }
    const save = () => { try { sessionStorage.setItem('execution-monitor-scroll', String(host?.scrollTop ?? 0)); } catch { /* unavailable storage */ } };
    host?.addEventListener('scroll', save); return () => host?.removeEventListener('scroll', save);
  }, []);

  const views = useMemo(() => alertViews(currentLc, schemes, user, currentDate), [currentLc, schemes, user, currentDate]);
  const open = views.filter((v) => v.state !== '已解除');
  const alertN = useMemo(() => { const m = new Map<string, number>(); open.forEach((v) => { if (v.rec.schemeId) m.set(v.rec.schemeId, (m.get(v.rec.schemeId) ?? 0) + 1); }); return m; }, [open]);

  const allFacts = useMemo(() => facts(lc, visible, today), [lc, visible, today]);
  const mine = useMemo(() => scopeFacts(allFacts, user), [allFacts, user]);
  /* 筛选 */
  const fFacts = useMemo(() => mine.filter((f) => status.includes(f.status) && (!org || inOrg(org, f.org)) && (!channel || f.channel === channel) && (!category || f.category === category) && (!onlyAlert || alertN.has(f.schemeId))),
    [mine, status, org, channel, category, onlyAlert, alertN]);
  const amountsByScheme = useMemo(() => {
    const amounts = new Map<string, Amounts>();
    for (const f of fFacts) {
      const row = amounts.get(f.schemeId) ?? { estimate: 0, occupied: 0, due: 0, settled: 0 };
      row.estimate += f.estimate;
      row.occupied += f.occupied;
      row.due += f.due;
      row.settled += f.settled;
      amounts.set(f.schemeId, row);
    }
    return amounts;
  }, [fFacts]);
  const scopedOrg = org ?? (orgLevel(user.orgId) === '中支' ? user.orgId : undefined);
  const localShare = !!scopedOrg && orgLevel(scopedOrg) === '中支';
  const rows: Row[] = useMemo(() => visible.flatMap((s) => {
    const amounts = amountsByScheme.get(s.id);
    const rt = lc.runtimes.find((r) => r.schemeId === s.id);
    if (!amounts || !rt) return [];
    const m = lc.masters.find((x) => x.id === rt.masterId);
    const e = execOf(s, rt, today, m?.targets);
    const district = localShare ? boardOf(lc, s, rt, today).orgs.find(row => row.key === scopedOrg) : undefined;
    const target = localShare ? (district?.target ?? null) : e.target;
    const actual = localShare ? (district?.actual ?? null) : e.actual;
    const targetRate = target && actual != null ? actual / target : null;
    return [{ s, rt, amounts, target, actual, targetRate, e, full: rt.kind === 'rule' && s.basic.periodEnd ? costAt(s, rt, s.basic.periodEnd) : rt.estimate ?? 0, net: amounts.settled, n: alertN.get(s.id) ?? 0, m }];
  }), [visible, amountsByScheme, lc, today, alertN, scopedOrg, localShare]);
  const scopeIds = new Set(fFacts.map(f => f.schemeId));
  const scopedViews = sp.get('alertScope') === 'all' ? views : views.filter(v => v.rec.schemeId ? scopeIds.has(v.rec.schemeId) : (!org || inOrg(org, v.rec.orgId)) && (!channel || v.rec.channel === channel));
  const scopedOpen = scopedViews.filter(v => v.state !== '已解除');
  const openEvent = (id: string) => { const v = views.find(v => v.rec.id === id); if (v?.rec.schemeId) jump(v.rec.schemeId, 'r', id); else go({ rec: id }); };
  const previewRow = rows.find(r => r.s.id === preview);
  const sortedRows = [...rows].sort((a, b) => sp.get('sort') === 'due' ? b.amounts.due - a.amounts.due : sp.get('sort') === 'target' ? (a.targetRate ?? 2) - (b.targetRate ?? 2) : b.n - a.n);
  const orgOptions = useMemo(() => { const set = new Set(mine.flatMap((f) => [f.branch, f.org])); return flatOrgs.filter((o) => set.has(o.id)).map((o) => ({ value: o.id, label: o.level === '中支' ? `　${o.name}` : o.name })); }, [mine]);
  const channelOptions = useMemo(() => [...new Set(mine.map((f) => f.channel))].map((c) => ({ value: c, label: channelDisplayName(c as Scheme['basic']['channel']) })), [mine]);
  const categoryOptions = categories.filter((c) => mine.some((f) => f.category === c.value)).map((c) => ({ value: c.value, label: c.label }));
  const upcoming = visible.filter((s) => s.status === 'approved').length;

  /* 汇总数：按筛选后的事实行合计（选择机构时为该机构的执行份额） */
  const sumF = (k: 'occupied' | 'due' | 'settled' | 'estimate') => Math.round(fFacts.reduce((a, f) => a + f[k], 0) * 100) / 100;
  const over = rows.filter((r) => ['approved', ...IN_TERM].includes(r.s.status) && r.rt.kind === 'rule' && r.rt.occupied > 0 && r.full > r.rt.occupied);
  const live = rows.filter((r) => r.rt.kind === 'rule' && IN_TERM.includes(r.s.status) && (r.rt.estimate ?? 0) > 0);
  const ledgerLive = rows.filter((r) => r.rt.kind === 'ledger' && IN_TERM.includes(r.s.status)).length;
  const wsum = live.reduce((a, r) => a + (r.rt.estimate ?? 0), 0);
  const line = {
    time: wsum ? live.reduce((a, r) => a + r.e.timeRate * (r.rt.estimate ?? 0), 0) / wsum : 0,
    cost: wsum ? live.reduce((a, r) => a + r.e.cost, 0) / wsum : 0,

  };
  const targetGroups = [...new Set(live.map(r => `${r.e.targetLabel}|${r.e.targetUnit}`))].map(key => {
    const group = live.filter(r => `${r.e.targetLabel}|${r.e.targetUnit}` === key && r.target != null && r.actual != null);
    const target = group.reduce((n, r) => n + (r.target ?? 0), 0), actual = group.reduce((n, r) => n + (r.actual ?? 0), 0);
    return { key, label: group[0]?.e.targetLabel, unit: group[0]?.e.targetUnit, rate: target > 0 ? actual / target : null, count: group.length };
  }).filter(g => g.count);
  const cfg = lc.settings.alert;
  const diff = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)} 个百分点`;

  /* 父方案汇总 */
  const masters = useMemo(() => {
    const m = new Map<string, Row[]>();
    rows.forEach((r) => m.set(r.rt.masterId, [...(m.get(r.rt.masterId) ?? []), r]));
    return [...m].map(([id, list]) => {
      const mm = list[0].m; const sum = (f: (r: Row) => number) => list.reduce((a, r) => a + f(r), 0);
      const a = mm ? dayNum(mm.periodStart) : 0, b = mm ? dayNum(mm.periodEnd) : 0;
      const est = sum((r) => r.amounts.estimate);
      return { id, m: mm, list, est, occupied: sum((r) => r.amounts.occupied), due: sum((r) => r.amounts.due), full: sum((r) => r.full), net: sum((r) => r.net), n: sum((r) => r.n),
        time: mm ? Math.max(0, Math.min(1, (dayNum(today) - a + 1) / Math.max(1, b - a + 1))) : 0, cost: est ? sum((r) => r.amounts.due) / est : 0 };
    }).sort((x, y) => (y.m?.periodStart ?? '').localeCompare(x.m?.periodStart ?? ''));
  }, [rows, today]);

  const tree = useMemo(() => orgTree(fFacts), [fFacts]);
  const level = user.role === 'admin' || user.orgId === 'HQ' ? 'hq' : orgLevel(user.orgId) === '分公司' ? 'branch' : 'sub';
  const levels: Dim[] = view === 'category' ? ['category', 'subCategory', 'scheme'] : level === 'hq' ? ['subject', 'branch', 'scheme'] : ['subject', 'scheme'];
  const rootLabel = org ? orgName(org) : level === 'hq' ? '全辖' : orgName(user.orgId);
  const drillPath: DrillPath = (() => {
    try {
      const value: unknown = JSON.parse(sp.get('drill') ?? '[]');
      return Array.isArray(value) && value.length < levels.length && value.every((v, i) => v && v.dim === levels[i] && typeof v.key === 'string' && typeof v.label === 'string') ? value : [];
    } catch { return []; }
  })();

  const stamp = today.replace(/-/g, '');
  const exportRows = () => download(`子方案执行明细表-${stamp}.csv`, toCsv(
    ['主方案', '子方案', '统计机构', '制定机构', '渠道', '状态', '开始日期', '结束日期', '时间进度', '投入进度', '目标指标', '目标值', '实际值', '目标达成', '现行预算（元）', '预算占用（元）', '累计应兑（元）', '全期预计应兑（元）', '已兑现净额（元）', '未解除预警（项）'],
    rows.map((r) => [r.m?.name ?? '', r.s.basic.name, scopedOrg ? orgName(scopedOrg) : '当前权限范围', orgName(r.s.basic.orgId), r.s.basic.channel, SCHEME_STATUS_TEXT[r.s.status], r.s.basic.periodStart ?? '', r.s.basic.periodEnd ?? '', pct(r.e.timeRate), r.rt.kind === 'ledger' ? '按清单结算' : fmtRate(r.amounts.due, r.amounts.estimate), r.e.targetLabel, r.target ?? '', r.actual ?? '', r.rt.kind === 'ledger' ? '' : pct(r.targetRate), r.amounts.estimate, r.amounts.occupied, r.amounts.due, localShare ? '' : r.full, r.net, r.n])));
  const exportMasters = () => download(`父方案执行汇总表-${stamp}.csv`, toCsv(
    ['主方案', '统计机构', '制定机构', '开始日期', '结束日期', '子方案（个）', '时间进度', '投入进度', '现行预算（元）', '预算占用（元）', '累计应兑（元）', '全期预计应兑（元）', '已兑现净额（元）', '未解除预警（项）'],
    masters.map((x) => [x.m?.name ?? '', scopedOrg ? orgName(scopedOrg) : '当前权限范围', x.m ? orgName(x.m.orgId) : '', x.m?.periodStart ?? '', x.m?.periodEnd ?? '', x.list.length, pct(x.time), pct(x.cost), x.est, x.occupied, x.due, localShare ? '' : x.full, x.net, x.n])));

  const bar = (v: number, mark: number, color: string) => <Flex gap={6} align="center"><div style={{ flex: 1 }}><RateBar value={v} mark={mark} color={color} /></div><span style={{ ...num, width: 40, textAlign: 'right', fontSize: 12 }}>{pct(v, 0)}</span></Flex>;
  const schemeCols = (compact = false) => [
    { title: '子方案', render: (_v: unknown, r: Row) => <div><a onClick={() => jump(r.s.id)}>{r.s.basic.name}</a><div className="muted">{compact ? '' : `${orgName(r.s.basic.orgId)}　`}{r.s.basic.periodStart} 至 {r.s.basic.periodEnd}</div></div> },
    { title: '状态', width: 80, render: (_v: unknown, r: Row) => <SchemeStatusTag status={r.s.status} /> },
    { title: '时间进度', width: 78, align: 'right' as const, render: (_v: unknown, r: Row) => <span style={num}>{pct(r.e.timeRate, 0)}</span> },
    { title: '投入进度', width: 128, render: (_v: unknown, r: Row) => (r.rt.kind === 'ledger' ? <Tooltip title="台账登记型方案兑现时按导入的兑现清单结算，不计算投入进度"><span className="muted">按清单结算</span></Tooltip> : bar(r.amounts.estimate ? r.amounts.due / r.amounts.estimate : 0, r.e.timeRate, (r.amounts.estimate ? r.amounts.due / r.amounts.estimate : 0) - r.e.timeRate > executionRule(lc, r.rt).costAhead ? '#dc2626' : '#1d4ed8')) },
    { title: '目标达成', width: 128, render: (_v: unknown, r: Row) => (r.rt.kind === 'ledger' || r.targetRate == null ? <span className="muted">—</span> : bar(r.targetRate, r.e.timeRate, r.e.timeRate > 0.2 && r.e.timeRate - r.targetRate > executionRule(lc, r.rt).targetLag ? '#d97706' : '#059669')) },
    { title: '预算占用', width: 104, align: 'right' as const, render: (_v: unknown, r: Row) => <Amt v={r.amounts.occupied} /> },
    { title: '累计应兑', width: 104, align: 'right' as const, render: (_v: unknown, r: Row) => <Amt v={r.amounts.due} /> },
    { title: '全期预计应兑', width: 112, align: 'right' as const, render: (_v: unknown, r: Row) => { const o = r.rt.kind === 'rule' && r.rt.occupied > 0 && r.full > r.rt.occupied; return <Amt v={localShare ? null : r.full} color={o ? '#dc2626' : undefined} strong={o} />; } },
    { title: '已兑现净额', width: 104, align: 'right' as const, render: (_v: unknown, r: Row) => <Amt v={r.net} /> },
    { title: '预警', width: 72, render: (_v: unknown, r: Row) => (r.n ? <a onClick={() => jump(r.s.id, 'r')}><Tag color="red" style={{ marginInlineEnd: 0, cursor: 'pointer' }}>{r.n} 项</Tag></a> : <span className="muted">正常</span>) },
    { title: '操作', width: 85, render: (_v: unknown, r: Row) => <a onClick={() => setPreview(r.s.id)}>快速预览</a> },
  ];
  const inTermOnly = status.length === 2 && IN_TERM.every((x) => status.includes(x));
  const empty = inTermOnly && !org && !channel && !category && !onlyAlert ? '当前没有在期方案' : '当前筛选条件下没有方案';

  return (
    <div className="page">
      <PageHeader title="执行监控" desc={`数据截至 ${today}。业绩时间口径按各方案约定，未约定的按承保时间。`} />
      <Segmented style={{ marginBottom: 16 }} value={mainTab} onChange={v => go({ tab: String(v), rec: undefined })} options={[{ value: 'exec', label: '方案执行' }, { value: 'alert', label: '预警中心' }, { value: 'publish', label: '发布与送达' }, { value: 'accrual', label: '预提任务' }]} />
      {['exec', 'alert'].includes(mainTab) && <><Card size="small" style={{ marginBottom: 12 }}>
        <Flex gap={10} align="center" wrap>
          <Select aria-label="机构" allowClear showSearch optionFilterProp="label" placeholder="全部机构" style={{ width: 170 }} value={org} onChange={setOrg} options={orgOptions} />
          <Select aria-label="渠道" allowClear placeholder="全部渠道" style={{ width: 130 }} value={channel} onChange={setChannel} options={channelOptions} />
          <Select aria-label="方案大类" allowClear placeholder="全部大类" style={{ width: 140 }} value={category} onChange={setCategory} options={categoryOptions} />
          <Select aria-label="方案状态" mode="multiple" maxTagCount="responsive" placeholder="方案状态" style={{ minWidth: 220, maxWidth: 360 }} value={status} onChange={(v) => setStatus(v.length ? v : IN_TERM)} options={ANALYSIS_STATUS.map((x) => ({ value: x, label: SCHEME_STATUS_TEXT[x] }))} />
          <DatePicker aria-label="数据截止日" allowClear={false} value={dayjs(today)} disabledDate={d => d.format('YYYY-MM-DD') > currentDate} onChange={d => setFilter('asOf', d?.format('YYYY-MM-DD'))} />
          <Checkbox checked={onlyAlert} onChange={(e) => setOnlyAlert(e.target.checked)}>仅看预警</Checkbox>
          {(org || channel || category || onlyAlert || !inTermOnly) && <a onClick={() => { setSp(prev => patchParams(prev, { org: undefined, channel: undefined, category: undefined, onlyAlert: undefined, status: undefined, page: undefined }), { replace: true }); }}>重置</a>}
          <Typography.Text type="secondary" style={{ fontSize: 12.5, marginLeft: 'auto' }}>默认显示在期方案（执行中、兑现中）；已立项待开始 {upcoming} 个</Typography.Text>
        </Flex>
      </Card>
      <div className="kpi-grid">
        <Kpi label={inTermOnly ? '在期方案' : '子方案'} value={rows.length} unit="个" hint={`执行中 ${rows.filter((r) => r.s.status === 'running').length}　兑现中 ${rows.filter((r) => r.s.status === 'settling').length}`} />
        <Kpi label="预算占用" value={fmtWan(sumF('occupied'))} unit="万元" hint={`现行预算 ${fmtWan(sumF('estimate'))} 万元`} />
        <Kpi label="累计应兑" value={fmtWan(sumF('due'))} unit="万元" hint={`占预算占用 ${fmtRate(sumF('due'), sumF('occupied'))}`} />
        <Kpi label="已兑现净额" value={fmtWan(sumF('settled'))} unit="万元" hint={`占累计应兑 ${fmtRate(sumF('settled'), sumF('due'))}`} />
        <Kpi label={localShare ? "相关方案整体预计超预算" : "全期应兑预计超预算"} value={over.length} unit="个" color={over.length ? '#dc2626' : undefined} hint={over.length ? `预计超出 ${fmtWan(over.reduce((a, r) => a + r.full - r.rt.occupied, 0))} 万元` : '均在预算占用以内'} />
        <Kpi label={sp.get('alertScope') === 'all' ? '权限范围未解除预警' : '当前筛选未解除预警'} value={scopedOpen.length} unit="项" color={scopedOpen.some((v) => v.state === '待处置') ? '#dc2626' : undefined} hint={`待处置 ${scopedOpen.filter((v) => v.state === '待处置').length}　处置中 ${scopedOpen.filter((v) => v.state === '处置中').length}`} onClick={() => go({ tab: 'alert' })} />
      </div></>}
      {mainTab === 'exec' && live.length > 0 && <Card size="small" style={{ marginBottom: 12 }} title={localShare ? '相关方案整体进度对照' : '在期方案进度对照'} extra={<Typography.Text type="secondary" style={{ fontSize: 12 }}>{live.length} 个在期方案按现行预算加权{ledgerLive > 0 && `；不含 ${ledgerLive} 个台账登记型方案（按导入清单结算，不计算进度）`}</Typography.Text>}>
        {[{ k: '时间进度', v: line.time, c: '#9ca3af', d: '' },
          { k: '投入进度', v: line.cost, c: line.cost - line.time > cfg.costAhead ? '#dc2626' : '#1d4ed8', d: `较时间进度 ${diff(line.cost - line.time)}` }].map((x) => (
          <Flex key={x.k} align="center" gap={12} style={{ marginBottom: 8 }}>
            <span style={{ width: 70, fontSize: 13 }}>{x.k}</span>
            <div style={{ flex: 1 }}><RateBar value={x.v} mark={x.k === '时间进度' ? undefined : line.time} color={x.c} /></div>
            <b style={{ ...num, width: 56, textAlign: 'right' }}>{pct(x.v)}</b>
            <span className="muted" style={{ width: 190 }}>{x.d}</span>
          </Flex>
        ))}
        <Flex gap={8} wrap style={{ marginTop: 12 }}>{targetGroups.map(g => <Tag key={g.key}>{g.label}（{g.unit}）：{pct(g.rate)} · {g.count} 个方案</Tag>)}</Flex>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>目标按相同指标与单位汇总实际值和目标值；不同指标不合并成一个达成率。</Typography.Text>
      </Card>}
      <Tabs activeKey={tab} onChange={(k) => go({ tab: k }, true)} items={[
        { key: 'exec', label: `子方案明细（${rows.length}）`, children: <>
          <Flex justify="space-between" align="center" style={{ marginBottom: 8 }}>
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>{localShare ? `${orgName(scopedOrg!)}执行份额（万元）。目标按机构明细取值，期末预测仅在方案整体看板提供。` : '点击子方案进入统一执行工作区；返回保留当前筛选。金额单位：万元。'}</Typography.Text>
            <Space><Select aria-label="执行列表排序" value={sp.get('sort') ?? 'alert'} onChange={v => setFilter('sort', v)} options={[{ value: 'alert', label: '预警优先' }, { value: 'due', label: '应兑从高到低' }, { value: 'target', label: '达成从低到高' }]} /><Button icon={<DownloadOutlined />} disabled={!rows.length} onClick={exportRows}>导出明细表</Button></Space>
          </Flex>
          <Table<Row> size="middle" rowKey={(r) => r.s.id} dataSource={sortedRows} rowClassName={r => r.s.id === sp.get('focus') ? 'execution-focus-row' : ''} pagination={{ current: Math.min(Math.max(1, Number(sp.get('page')) || 1), Math.max(1, Math.ceil(rows.length / 12))), onChange: page => go({ page: String(page) }, true), pageSize: 12, hideOnSinglePage: true }} locale={{ emptyText: empty }} columns={schemeCols()} />
        </> },
        { key: 'master', label: `父方案汇总（${masters.length}）`, children: <>
          <Flex justify="space-between" align="center" style={{ marginBottom: 8 }}>
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>{localShare ? `${orgName(scopedOrg!)}执行份额，按主方案汇总（万元）。` : '按主方案汇总其下子方案的预算占用、应兑与兑现（万元）。'}</Typography.Text>
            <Button icon={<DownloadOutlined />} disabled={!masters.length} onClick={exportMasters}>导出汇总表</Button>
          </Flex>
          <Table size="middle" rowKey="id" dataSource={masters} pagination={{ pageSize: 10, hideOnSinglePage: true }} locale={{ emptyText: empty }}
            expandable={{ expandedRowRender: (x) => <Table<Row> size="small" rowKey={(r) => r.s.id} dataSource={x.list} pagination={false} columns={schemeCols(true)} /> }}
            columns={[
              { title: '主方案', render: (_v, x) => <div>{x.m ? <a onClick={() => nav(`/plans/${x.id}`)}>{x.m.name}</a> : '—'}<div className="muted">{x.m ? `${orgName(x.m.orgId)}　${x.m.periodStart} 至 ${x.m.periodEnd}` : ''}</div></div> },
              { title: '子方案（个）', width: 92, align: 'right', render: (_v, x) => <span style={num}>{x.list.length}</span> },
              { title: '时间进度', width: 78, align: 'right', render: (_v, x) => <span style={num}>{pct(x.time, 0)}</span> },
              { title: '投入进度', width: 128, render: (_v, x) => bar(x.cost, x.time, x.cost - x.time > cfg.costAhead ? '#dc2626' : '#1d4ed8') },
              { title: '现行预算', width: 104, align: 'right', render: (_v, x) => <Amt v={x.est} /> },
              { title: '预算占用', width: 104, align: 'right', render: (_v, x) => <Amt v={x.occupied} /> },
              { title: '累计应兑', width: 104, align: 'right', render: (_v, x) => <Amt v={x.due} /> },
              { title: '全期预计应兑', width: 112, align: 'right', render: (_v, x) => <Amt v={localShare ? null : x.full} color={x.occupied > 0 && x.full > x.occupied ? '#dc2626' : undefined} strong={x.occupied > 0 && x.full > x.occupied} /> },
              { title: '已兑现净额', width: 104, align: 'right', render: (_v, x) => <Amt v={x.net} /> },
              { title: '预警', width: 72, render: (_v, x) => (x.n ? <Tag color="red" style={{ marginInlineEnd: 0 }}>{x.n} 项</Tag> : <span className="muted">正常</span>) },
            ]}
            summary={() => (masters.length > 1 ? <Table.Summary.Row style={{ background: '#fafafa' }}>
              <Table.Summary.Cell index={0} /><Table.Summary.Cell index={1}><b>合计</b></Table.Summary.Cell><Table.Summary.Cell index={2} align="right"><b style={num}>{rows.length}</b></Table.Summary.Cell><Table.Summary.Cell index={3} /><Table.Summary.Cell index={4} />
              {(['est', 'occupied', 'due', 'full', 'net'] as const).map((k, i) => <Table.Summary.Cell key={k} index={5 + i} align="right"><Amt strong v={localShare && k === 'full' ? null : masters.reduce((a, x) => a + x[k], 0)} /></Table.Summary.Cell>)}
              <Table.Summary.Cell index={10} />
            </Table.Summary.Row> : null)} />
        </> },
        { key: 'org', label: '汇总分析', children: <>
          <Flex gap={12} align="center" wrap style={{ marginBottom: 12 }}>
            <Segmented value={view} onChange={(v) => setView(v as View)} options={[{ value: 'org', label: '按机构' }, { value: 'category', label: '按方案大类' }, { value: 'subject', label: '按预算科目' }]} />
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>
              {view === 'org' ? '逐层展开：分公司 → 中支 → 四级机构。分公司统一制定的方案按各执行机构的执行占比列示，各层合计等于上一层。' : '点击名称逐层查看，末层进入方案档案。'}
            </Typography.Text>
          </Flex>
          {view === 'org'
            ? <Table<OrgNode> size="middle" rowKey="key" dataSource={tree} pagination={false} scroll={{ x: 'max-content' }} locale={{ emptyText: empty }} expandable={{ defaultExpandedRowKeys: tree.length === 1 ? [tree[0].key] : [], indentSize: 18 }}
              columns={[
                { title: '机构', render: (_v, n) => <span style={{ fontWeight: n.level === '分公司' || n.level === '总公司' ? 600 : undefined }}>{n.label}</span> },
                { title: '层级', width: 90, render: (_v, n) => <span className="muted">{n.level}</span> },
                { title: '子方案（个）', width: 100, align: 'right', render: (_v, n) => <span style={num}>{n.schemes}</span> },
                { title: '预算占用（万元）', width: 140, align: 'right', render: (_v, n) => <span style={num}>{fmtWan(n.occupied)}</span> },
                { title: '累计应兑（万元）', width: 140, align: 'right', render: (_v, n) => <span style={num}>{fmtWan(n.due)}</span> },
                { title: '应兑占预算占用', width: 180, render: (_v, n) => <Flex gap={6} align="center"><div style={{ flex: 1 }}><RateBar value={n.occupied ? n.due / n.occupied : 0} mark={line.time || undefined} /></div><span style={{ ...num, width: 48, textAlign: 'right', fontSize: 12 }}>{fmtRate(n.due, n.occupied)}</span></Flex> },
                { title: '已兑现净额（万元）', width: 150, align: 'right', render: (_v, n) => <span style={num}>{fmtWan(n.settled)}</span> },
                { title: '操作', width: 100, render: (_v, n) => (n.orgId && n.level !== '总公司' ? <a onClick={() => { go({ org: n.orgId, tab: 'exec', page: undefined }, true); }}>查看子方案</a> : null) },
              ]} />
            : <DrillTable key={`${view}-${org}-${channel}-${category}-${status.join()}-${onlyAlert}`} facts={fFacts} levels={levels} rootLabel={rootLabel} mode="exec" archiveTab="exec" emptyText={empty} onScheme={id => jump(id)} pathState={[drillPath, path => go({ drill: path.length ? JSON.stringify(path) : undefined }, true)]} />}
        </> },
        { key: 'alert', label: `预警事项（${scopedOpen.length}）`, children: <><Flex gap={12} style={{ marginBottom: 12 }}><Button onClick={() => go({ alertScope: sp.get('alertScope') === 'all' ? undefined : 'all' }, true)}>{sp.get('alertScope') === 'all' ? '返回当前筛选' : `查看权限范围全部预警（${open.length}）`}</Button><Typography.Text type="secondary">预警使用当前最新批次，点击事项定位同一子方案事件。</Typography.Text></Flex><AlertList views={scopedViews} onOpen={openEvent} onScheme={id => jump(id, 'r')} /></> },
        { key: 'log', label: '处置记录', children: <AlertLog views={scopedViews} onOpen={openEvent} /> },
        { key: 'rule', label: '预警规则', children: <RuleList views={views} /> },
        { key: 'publish', label: '发布与送达', children: <PublicationPanel /> },
        { key: 'accrual', label: '预提任务', children: <AccrualTasks /> },
      ].filter(item => mainTab === 'exec' ? ['exec', 'master', 'org'].includes(item.key) : mainTab === 'alert' ? ['alert', 'log', 'rule'].includes(item.key) : item.key === mainTab)} />
      <Drawer title="子方案快速预览" open={!!preview} onClose={() => setPreview(undefined)} size="large">
        {previewRow && <><Typography.Title level={4}>{previewRow.s.basic.name}</Typography.Title><Typography.Paragraph>{orgName(previewRow.s.basic.orgId)}｜{previewRow.s.basic.channel}｜v{previewRow.s.version}</Typography.Paragraph><div className="kpi-grid"><Kpi label="累计应兑" value={fmtWan(previewRow.amounts.due)} unit="万元" /><Kpi label="目标达成" value={pct(previewRow.targetRate)} /><Kpi label="未解除预警" value={previewRow.n} unit="项" /></div><Button type="primary" onClick={() => jump(previewRow.s.id)}>进入方案执行工作区</Button></>}
      </Drawer>
      {recId && <HandleDrawer key={recId} view={views.find((v) => v.rec.id === recId)} onClose={() => go({ rec: undefined })} onScheme={id => jump(id)} />}
    </div>
  );
}
