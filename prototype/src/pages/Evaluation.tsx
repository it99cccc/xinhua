/**
 * 方案评价：评价清单（含目标对照的投产分析）、主方案汇总、方案成效（多维筛选与逐层穿透）、机构对标与同类方案对照。
 * 入库候选与方案模板在“方案库”页（/scheme-library）。
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Card, Drawer, Empty, Flex, Select, Space, Table, Tabs, Tag, Typography } from 'antd';
import { useLC, useAct } from '@/store/lifecycle';
import { useStore } from '@/store';
import { PageHeader, SchemeStatusTag } from '@/components/common';
import { DocLink, DocStatusTag, Kpi, RateBar, SchemeLink } from '@/components/lc';
import { DrillTable } from '@/components/drill';
import { genEvaluate } from '@/utils/engine';
import { canOperate, orgLevel, pct } from '@/utils/lc';
import { dimLabel, facts, fmtRate, fmtRoi, fmtWan, fmtYuan, metricsOf, quarterOf, rollup, scopeFacts, total, type Agg, type Dim } from '@/utils/analysis';
import { rewardNarrative, schemeOneLine } from '@/utils/describe';
import { pickTab } from '@/utils/form';
import { categories, orgName, subCategoryLabel } from '@/mock/library';
import type { Scheme } from '@/types/scheme';
import type { EvalMetrics } from '@/types/lifecycle';
import { FOLLOW_UP_COLOR, RATING_COLOR, liveMetrics, masterSummary, qty, suggestFollowUp, suggestRating, type MasterRow } from '@/utils/evaluation';
import { canExtract, candidates } from '@/utils/schemeLibrary';
import { EvalReport, RatingBasis, RatingTag } from '@/pages/evaluation/EvalReport';

const RATE_COLOR = RATING_COLOR;
const TABS = ['eval', 'master', 'roi', 'bench'] as const;
const num: React.CSSProperties = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const Amt = ({ v, strong }: { v: number | null | undefined; strong?: boolean }) => <span style={{ ...num, fontWeight: strong ? 600 : undefined }}>{fmtYuan(v)}</span>;
/** 效益指标：金额类产出显示投产比，人数类产出显示单位投入 */
const effText = (m: Pick<EvalMetrics, 'outputUnit' | 'roi' | 'intensity' | 'output'>) => (m.outputUnit === '元' ? `投产比 ${fmtRoi(m.roi > 0 ? m.roi : null)}` : m.output > 0 && m.intensity > 0 ? `单位投入 ${fmtYuan(m.intensity)} 元/${m.outputUnit}` : '—');
const outText = (m: Pick<EvalMetrics, 'outputUnit' | 'output' | 'outputLabel'>) => (m.outputUnit === '元' ? `${fmtWan(m.output)} 万元` : `${m.output.toLocaleString('zh-CN')} ${m.outputUnit}`);

export default function Evaluation() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { lc, user, can, visible, today } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const tab = pickTab(sp.get('tab'), TABS);
  const level = user.role === 'admin' || user.orgId === 'HQ' ? 'hq' : orgLevel(user.orgId) === '分公司' ? 'branch' : 'sub';
  const orgDim: Dim = level === 'hq' ? 'branch' : 'org';

  /* ---------- 方案评价 ---------- */
  const netOf = useMemo(() => { const m = new Map<string, number>(); lc.entries.forEach((e) => { if (e.schemeId && e.d.settled) m.set(e.schemeId, (m.get(e.schemeId) ?? 0) + e.d.settled); }); return m; }, [lc.entries]);
  const rows = visible.filter((s) => ['settled', 'evaluated', 'terminated'].includes(s.status)).flatMap((s) => {
    const rt = lc.runtimes.find((r) => r.schemeId === s.id);
    if (!rt) return [];
    const doc = lc.docs.find((d) => d.type === 'evaluate' && d.schemeIds[0] === s.id && d.status !== 'voided');
    return [{ s, rt, doc, m: liveMetrics(lc, schemes, s, rt, today), net: netOf.get(s.id) ?? 0 }];
  });
  const done = rows.filter((r) => r.doc?.status === 'approved');
  const pendingCount = rows.filter((r) => !r.doc || ['draft', 'rejected', 'withdrawn'].includes(r.doc.status)).length;
  const knownRates = done.flatMap((r) => r.m.targetRate == null ? [] : [r.m.targetRate]);
  const start = (sid: string) => { const d = act((c) => genEvaluate(c, sid)); if (d) nav(`/docs/${d}`); };
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const picks = candidates(lc, visible).filter(canExtract);
  const [openId, setOpenId] = useState<string>();
  const open = rows.find((r) => r.s.id === openId);
  const masters = useMemo(() => masterSummary(lc, schemes, visible, today), [lc, schemes, visible, today]);
  // 方案库已独立成页：原“推荐萃取”“方案模板库”页签的链接转到方案库
  const legacy = sp.get('tab');
  useEffect(() => { if (legacy === 'tpl' || legacy === 'pick') nav(`/scheme-library${legacy === 'pick' ? '?tab=candidate' : ''}`, { replace: true }); }, [legacy, nav]);

  /* ---------- 投产分析 ---------- */
  const all = useMemo(() => scopeFacts(facts(lc, visible, today), user).filter((f) => f.status !== 'approved'), [lc, visible, today, user]);
  const [fOrg, setFOrg] = useState<string>();
  const [fChannel, setFChannel] = useState<string>();
  const [fYear, setFYear] = useState<number>();
  const [fQuarter, setFQuarter] = useState<number>();
  const [fCat, setFCat] = useState<string>();
  const uniq = <T,>(xs: T[]) => [...new Set(xs)];
  const orgOpts = useMemo(() => { const m = new Map<string, string>(); all.forEach((f) => m.set(f[orgDim], dimLabel(f, orgDim))); return [...m].map(([value, label]) => ({ value, label })); }, [all, orgDim]);
  const catOpts = categories.filter((c) => all.some((f) => f.category === c.value)).map((c) => ({ value: c.value, label: c.label }));
  const filtered = useMemo(() => all.filter((f) => (!fOrg || f[orgDim] === fOrg) && (!fChannel || f.channel === fChannel) && (!fYear || Number(f.end.slice(0, 4)) === fYear) && (!fQuarter || quarterOf(f.end) === fQuarter) && (!fCat || f.category === fCat)), [all, orgDim, fOrg, fChannel, fYear, fQuarter, fCat]);
  const agg = total(filtered);
  const roiLevels: Dim[] = level === 'sub' ? ['category', 'scheme'] : [orgDim, 'category', 'scheme'];
  const rootLabel = level === 'hq' ? '全辖' : orgName(user.orgId);

  /* ---------- 机构对标 ---------- */
  const [bCat, setBCat] = useState<string>();
  const [bSub, setBSub] = useState<string>();
  const [picked, setPicked] = useState<string[]>([]);
  const cat = bCat && catOpts.some((c) => c.value === bCat) ? bCat : catOpts[0]?.value;
  const subOpts = uniq(all.filter((f) => f.category === cat).map((f) => f.subCategory)).map((v) => ({ value: v, label: subCategoryLabel(v) }));
  const sub = bSub && subOpts.some((o) => o.value === bSub) ? bSub : undefined;
  const benchFacts = all.filter((f) => f.category === cat && (!sub || f.subCategory === sub));
  const money = benchFacts.some((f) => f.money);
  const unitName = benchFacts.find((f) => !f.money)?.outputUnit ?? '人';
  const byOrg = rollup(benchFacts, orgDim);
  const eff = (a: Agg) => (money ? a.roi : a.unitCost);
  const effs = byOrg.map(eff).filter((v): v is number => v != null);
  const best = effs.length ? (money ? Math.max(...effs) : Math.min(...effs)) : null;
  const maxEff = effs.length ? Math.max(...effs) : 0;
  const benchSum = total(benchFacts);
  const bySchemes = rollup(benchFacts, 'scheme');
  const subOf = (id: string) => schemes.find((s) => s.id === id)?.basic.subCategory;
  const pickedOk = picked.filter((id) => bySchemes.some((a) => a.key === id));
  const pair = pickedOk.length === 2 ? pickedOk.map((id) => schemes.find((s) => s.id === id)).filter((s): s is Scheme => !!s) : [];

  const compare = () => {
    const cols = pair.map((s) => {
      const rt = lc.runtimes.find((r) => r.schemeId === s.id)!;
      const m = metricsOf(lc, s, rt, today);
      const doc = lc.docs.find((d) => d.type === 'evaluate' && d.schemeIds[0] === s.id && d.status === 'approved');
      let rules: string[] = [];
      try {
        rules = rt.kind === 'ledger' ? [`按台账登记结算：${rt.ledger?.item ?? '—'}`]
          : s.rewards.map((r) => `${r.name}：${(rewardNarrative(r, s).find((x) => x.title === '奖励标准')?.lines ?? []).slice(0, 3).join('；')}`);
      } catch { rules = s.rewards.map((r) => r.name); }
      return { s, rt, m, doc, rules };
    });
    const line = (label: string, f: (c: typeof cols[number]) => React.ReactNode) => ({ label, a: f(cols[0]), b: f(cols[1]) });
    const data = [
      line('制定机构', (c) => orgName(c.s.basic.orgId)),
      line('方案概要', (c) => schemeOneLine(c.s, c.rt.estimate)),
      line('规则摘要', (c) => (c.rules.length ? <div>{c.rules.map((t, i) => <div key={i} style={{ marginBottom: 2 }}>{t}</div>)}</div> : '—')),
      line('立项预算（元）', (c) => <Amt v={c.rt.estimate} />),
      line('实际投入（元）', (c) => <Amt v={c.m.cost} />),
      line('预算执行率', (c) => pct(c.m.budgetRate)),
      line('覆盖与达标', (c) => `参与 ${c.m.people.toLocaleString('zh-CN')} 人，达标 ${c.m.reach.toLocaleString('zh-CN')} 人`),
      line(cols[0].m.outputLabel, (c) => outText(c.m)),
      line(`${cols[0].m.targetLabel}达成率`, (c) => pct(c.m.targetRate)),
      line(money ? '投产比' : `单位投入（元/${unitName}）`, (c) => <b style={num}>{money ? fmtRoi(c.m.cost > 0 ? c.m.roi : null) : fmtYuan(c.m.output > 0 && c.m.cost > 0 ? c.m.intensity : null)}</b>),
      line('评价等级', (c) => (c.doc?.payload.rating ? <Tag color={RATE_COLOR[c.doc.payload.rating]} style={{ marginInlineEnd: 0 }}>{c.doc.payload.rating}</Tag> : <span className="muted">尚未评价</span>)),
      line('评价结论', (c) => c.doc?.payload.conclusion ?? '—'),
    ];
    return (
      <Card size="small" style={{ marginTop: 12 }} title="同类方案对照" extra={<a onClick={() => setPicked([])}>取消对照</a>}>
        <Table size="small" rowKey="label" dataSource={data} pagination={false}
          columns={[
            { title: '对照项', dataIndex: 'label', width: 150 },
            { title: <SchemeLink s={pair[0]} tab="eval" />, dataIndex: 'a', width: '42%' },
            { title: <SchemeLink s={pair[1]} tab="eval" />, dataIndex: 'b', width: '42%' },
          ]} />
      </Card>
    );
  };

  return (
    <div className="page">
      <PageHeader title="方案评价" desc="对照立项时的预算与目标做投产分析，形成评价结论；评价结果用于后续同类方案的立项参考和方案库入库。" />
      <div className="kpi-grid">
        <Kpi label="待评价" value={pendingCount} unit="个" color={pendingCount > 0 ? '#d97706' : undefined} />
        <Kpi label="评价审核中" value={rows.filter((r) => r.doc?.status === 'approving').length} unit="个" />
        <Kpi label="已评价" value={done.length} unit="个" hint={['优秀', '良好', '一般', '较差'].map((k) => [k, done.filter((r) => r.doc?.payload.rating === k).length] as const).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join('　') || undefined} />
        <Kpi label="平均目标达成率" value={knownRates.length ? pct(avg(knownRates)) : '—'} hint={`已评价且有量化目标 ${knownRates.length} 个`} />
        <Kpi label="平均预算执行率" value={done.length ? pct(avg(done.map((r) => r.m.budgetRate))) : '—'} hint="已评价方案" />
        <Kpi label="可入方案库" value={picks.length} unit="个" hint="已评价、达到入库条件或评价人推荐" onClick={() => nav('/scheme-library?tab=candidate')} />
      </div>
      <Tabs activeKey={tab} onChange={(k) => setSp(k === 'eval' ? {} : { tab: k }, { replace: true })} items={[
        { key: 'eval', label: `方案评价（${rows.length}）`, children:
          <Table size="middle" rowKey={(r) => r.s.id} dataSource={rows} pagination={{ pageSize: 12, hideOnSinglePage: true }} scroll={{ x: 'max-content' }} locale={{ emptyText: '暂无已结清方案' }}
            columns={[
              { title: '子方案', render: (_v, r) => <div><SchemeLink s={r.s} tab="eval" /><div className="muted">{subCategoryLabel(r.s.basic.subCategory)}</div></div> },
              { title: '状态', width: 90, render: (_v, r) => <SchemeStatusTag status={r.s.status} /> },
              { title: '立项预算（元）', width: 140, align: 'right', render: (_v, r) => <Amt v={r.rt.estimate} /> },
              { title: '已兑现净额（元）', width: 140, align: 'right', render: (_v, r) => <Amt v={r.net} /> },
              { title: '预算执行率', width: 100, align: 'right', render: (_v, r) => pct(r.m.budgetRate) },
              { title: '目标达成率', width: 100, align: 'right', render: (_v, r) => pct(r.m.targetRate) },
              { title: '投产比 / 单位投入', width: 190, align: 'right', render: (_v, r) => effText(r.m) },
              { title: '评价等级', width: 130, render: (_v, r) => (r.doc?.status === 'approved' ? <RatingTag r={r.doc.payload.rating} /> : r.m.targetRate == null ? <span className="muted">无量化目标，待人工评价</span> : r.m.cost <= 0 ? <span className="muted">未发生兑现，不作等级建议</span> : <span className="muted">系统建议 {r.doc?.payload.sysRating ?? suggestRating(r.m).rating}</span>) },
              { title: '后续建议', width: 90, render: (_v, r) => { const f = r.doc?.status === 'approved' ? r.doc.payload.followUp ?? suggestFollowUp(r.doc.payload.rating) : undefined; return f ? <Tag color={FOLLOW_UP_COLOR[f]} style={{ marginInlineEnd: 0 }}>{f}</Tag> : '—'; } },
              { title: '评价单', width: 210, render: (_v, r) => (r.doc ? <span><DocLink doc={r.doc} />　<DocStatusTag status={r.doc.status} /></span> : can('eval.create') && canOperate(user, r.s.basic.orgId, r.s.basic.channel) ? <a onClick={() => start(r.s.id)}>发起评价</a> : <span className="muted">待发起</span>) },
              { title: '操作', width: 90, fixed: 'right', render: (_v, r) => <a onClick={() => setOpenId(r.s.id)}>投产分析</a> },
            ]} /> },
        { key: 'master', label: `主方案汇总（${masters.length}）`, children:
          <Table<MasterRow> size="middle" rowKey={(r) => r.master.id} dataSource={masters} pagination={{ pageSize: 10, hideOnSinglePage: true }} scroll={{ x: 'max-content' }} locale={{ emptyText: '暂无已开始执行的主方案' }}
            expandable={{ expandedRowRender: (r) => <div style={{ padding: '4px 0 8px' }}>
              <div style={{ marginBottom: 8 }}><b>汇总评价：</b>{r.summary}</div>
              <Table size="small" rowKey={(k) => k.s.id} dataSource={r.kids} pagination={false}
                columns={[
                  { title: '子方案', render: (_v, k) => <SchemeLink s={k.s} tab="eval" /> },
                  { title: '状态', width: 90, render: (_v, k) => <SchemeStatusTag status={k.s.status} /> },
                  { title: '立项预算（元）', width: 140, align: 'right', render: (_v, k) => <Amt v={k.rt.origEstimate ?? k.rt.estimate} /> },
                  { title: '实际投入（元）', width: 140, align: 'right', render: (_v, k) => <Amt v={k.rt.settled} /> },
                  { title: '分目标', width: 230, render: (_v, k) => `${k.m.targetLabel} ${qty(k.m.target, k.m.targetLabel === k.m.outputLabel ? k.m.outputUnit : k.m.outputUnit === '元' ? '人' : k.m.outputUnit)}` },
                  { title: '目标达成率', width: 100, align: 'right', render: (_v, k) => pct(k.m.targetRate) },
                  { title: '投产比 / 单位投入', width: 190, align: 'right', render: (_v, k) => effText(k.m) },
                  { title: '评价等级', width: 90, render: (_v, k) => (k.doc?.status === 'approved' ? <RatingTag r={k.doc.payload.rating} /> : <span className="muted">{k.ended ? '待评价' : '执行中'}</span>) },
                  { title: '操作', width: 90, render: (_v, k) => (k.ended ? <a onClick={() => setOpenId(k.s.id)}>投产分析</a> : null) },
                ]} />
            </div> }}
            columns={[
              { title: '主方案', render: (_v, r) => <div><a onClick={() => nav(`/plans/${r.master.id}`)}>{r.master.name}</a><div className="muted">{orgName(r.master.orgId)}　{r.master.periodStart} 至 {r.master.periodEnd}</div></div> },
              { title: '子方案评价', width: 110, render: (_v, r) => <span>{r.done} / {r.kids.length} 个{r.need > r.done && <div className="muted">待评价 {r.need - r.done}</div>}</span> },
              { title: '立项预算（万元）', width: 130, align: 'right', render: (_v, r) => <span style={num}>{fmtWan(r.budget)}</span> },
              { title: '实际投入（万元）', width: 130, align: 'right', render: (_v, r) => <span style={num}>{fmtWan(r.cost)}</span> },
              { title: '预算执行率', width: 100, align: 'right', render: (_v, r) => fmtRate(r.cost, r.budget) },
              { title: '总目标与达成', width: 300, render: (_v, r) => (r.targets.length ? <div>{r.targets.map((t) => <div key={t.label}>{t.label}　目标 {qty(t.value, t.unit)}，达成 {qty(t.actual, t.unit)}（{pct(t.rate)}）</div>)}</div> : <span className="muted">未设量化总目标</span>) },
              { title: '评价等级分布', width: 170, render: (_v, r) => (Object.keys(r.ratings).length ? <Space size={4} wrap>{Object.entries(r.ratings).map(([k, n]) => <Tag key={k} color={RATE_COLOR[k]} style={{ marginInlineEnd: 0 }}>{k} {n}</Tag>)}</Space> : <span className="muted">尚无评价</span>) },
              { title: '后续建议', width: 150, render: (_v, r) => (Object.keys(r.followUps).length ? <Space size={4} wrap>{Object.entries(r.followUps).map(([k, n]) => <Tag key={k} color={FOLLOW_UP_COLOR[k]} style={{ marginInlineEnd: 0 }}>{k} {n}</Tag>)}</Space> : '—') },
            ]} /> },
        { key: 'roi', label: '方案成效', children: <>
          <Flex gap={10} wrap align="center" style={{ marginBottom: 12 }}>
            {level !== 'sub' && <Select allowClear placeholder="全部机构" style={{ width: 170 }} value={fOrg} onChange={setFOrg} options={orgOpts} />}
            <Select allowClear placeholder="全部渠道" style={{ width: 130 }} value={fChannel} onChange={setFChannel} options={uniq(all.map((f) => f.channel)).map((v) => ({ value: v, label: v }))} />
            <Select allowClear placeholder="全部年度" style={{ width: 130 }} value={fYear} onChange={setFYear} options={uniq(all.map((f) => Number(f.end.slice(0, 4)))).sort((a, b) => b - a).map((v) => ({ value: v, label: `${v}年` }))} />
            <Select allowClear placeholder="全部季度" style={{ width: 130 }} value={fQuarter} onChange={setFQuarter} options={[1, 2, 3, 4].map((v) => ({ value: v, label: `第${'一二三四'[v - 1]}季度` }))} />
            <Select allowClear placeholder="全部方案大类" style={{ width: 160 }} value={fCat} onChange={setFCat} options={catOpts} />
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>统计范围：已开始执行的方案，期间按方案期间止日归属；投入、产出取方案评价口径。</Typography.Text>
          </Flex>
          <div className="kpi-grid">
            <Kpi label="子方案" value={agg.schemes} unit="个" />
            <Kpi label="立项预算" value={fmtWan(agg.estimate)} unit="万元" />
            <Kpi label="实际投入" value={fmtWan(agg.input)} unit="万元" hint={`预算执行率 ${fmtRate(agg.input, agg.estimate)}`} />
            <Kpi label="保费产出" value={agg.inputMoney > 0 ? fmtWan(agg.outputMoney) : '—'} unit={agg.inputMoney > 0 ? '万元' : undefined} hint={`投产比 ${fmtRoi(agg.roi)}`} />
            <Kpi label="人数类产出" value={agg.outputHead > 0 ? agg.outputHead.toLocaleString('zh-CN') : '—'} unit={agg.outputHead > 0 ? '人' : undefined} hint={`单位投入 ${fmtYuan(agg.unitCost)}${agg.unitCost != null ? ' 元/人' : ''}`} />
          </div>
          <DrillTable key={[fOrg, fChannel, fYear, fQuarter, fCat].join('|')} facts={filtered} levels={roiLevels} rootLabel={rootLabel} mode="roi" archiveTab="eval" emptyText="当前筛选条件下没有方案" />
        </> },
        { key: 'bench', label: '机构对标', children: !cat ? <Empty description="暂无可对标的方案" /> : <>
          <Flex gap={10} wrap align="center" style={{ marginBottom: 12 }}>
            <Select style={{ width: 160 }} value={cat} onChange={(v) => { setBCat(v); setBSub(undefined); setPicked([]); }} options={catOpts} />
            <Select allowClear placeholder="全部子类" style={{ width: 240 }} value={sub} onChange={(v) => { setBSub(v); setPicked([]); }} options={subOpts} />
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>同一方案大类（子类）下各机构的投入与产出并排对照；{money ? '以投产比（产出 / 投入）衡量，越高越优。' : `产出为人数类指标，以单位投入（元/${unitName}）衡量，越低越优。`}</Typography.Text>
          </Flex>
          <Table<Agg> size="middle" rowKey="key" dataSource={byOrg} pagination={false} scroll={{ x: 'max-content' }} locale={{ emptyText: '暂无可对标的方案' }}
            columns={[
              { title: level === 'hq' ? '机构' : '执行机构', render: (_v, a) => <b>{a.label}</b> },
              { title: '子方案（个）', width: 100, align: 'right', render: (_v, a) => a.schemes },
              { title: '立项预算（万元）', width: 140, align: 'right', render: (_v, a) => <span style={num}>{fmtWan(a.estimate)}</span> },
              { title: '实际投入（万元）', width: 140, align: 'right', render: (_v, a) => <span style={num}>{fmtWan(a.input)}</span> },
              { title: '预算执行率', width: 100, align: 'right', render: (_v, a) => <span style={num}>{fmtRate(a.input, a.estimate)}</span> },
              { title: money ? '保费产出（万元）' : `产出（${unitName}）`, width: 140, align: 'right', render: (_v, a) => <span style={num}>{money ? fmtWan(a.outputMoney) : a.outputHead.toLocaleString('zh-CN')}</span> },
              { title: money ? '投产比' : `单位投入（元/${unitName}）`, width: 260, render: (_v, a) => { const v = eff(a); return v == null ? <span className="muted">—</span> : <Flex gap={8} align="center"><div style={{ flex: 1 }}><RateBar value={maxEff ? v / maxEff : 0} color={v === best ? '#059669' : '#1d4ed8'} /></div><span style={{ ...num, width: 90, textAlign: 'right', fontWeight: v === best ? 600 : undefined }}>{money ? fmtRoi(v) : fmtYuan(v)}</span></Flex>; } },
            ]}
            summary={() => (byOrg.length > 1 ? <Table.Summary.Row style={{ background: '#fafafa' }}>{[<b>合计</b>, benchSum.schemes, fmtWan(benchSum.estimate), fmtWan(benchSum.input), fmtRate(benchSum.input, benchSum.estimate), money ? fmtWan(benchSum.outputMoney) : benchSum.outputHead.toLocaleString('zh-CN'), <span style={{ display: 'block', textAlign: 'right' }}>{money ? fmtRoi(benchSum.roi) : fmtYuan(benchSum.unitCost)}</span>].map((c, i) => <Table.Summary.Cell key={i} index={i} align={i ? 'right' : undefined}><b style={num}>{c}</b></Table.Summary.Cell>)}</Table.Summary.Row> : null)} />
          <Flex justify="space-between" align="center" style={{ margin: '16px 0 8px' }}>
            <b>子方案明细</b>
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>勾选两个同一子类的子方案，可并排对照规则摘要、成本与成效。</Typography.Text>
          </Flex>
          <Table<Agg> size="middle" rowKey="key" dataSource={bySchemes} pagination={{ pageSize: 10, hideOnSinglePage: true }} scroll={{ x: 'max-content' }}
            rowSelection={{ selectedRowKeys: pickedOk, hideSelectAll: true, onChange: (keys) => setPicked(keys.map(String).slice(-2)), getCheckboxProps: (a) => ({ disabled: !pickedOk.includes(a.key) && (pickedOk.length >= 2 || (pickedOk.length === 1 && subOf(pickedOk[0]) !== subOf(a.key))) }) }}
            columns={[
              { title: '子方案', render: (_v, a) => <SchemeLink s={schemes.find((s) => s.id === a.key)} tab="eval" /> },
              { title: '制定机构', width: 130, render: (_v, a) => orgName(a.facts[0].ownerOrg) },
              { title: '方案子类', width: 220, render: (_v, a) => subCategoryLabel(a.facts[0].subCategory) },
              { title: '方案期间', width: 200, render: (_v, a) => `${a.facts[0].start} 至 ${a.facts[0].end}` },
              { title: '实际投入（万元）', width: 140, align: 'right', render: (_v, a) => <span style={num}>{fmtWan(a.input)}</span> },
              { title: money ? '保费产出（万元）' : `产出（${unitName}）`, width: 140, align: 'right', render: (_v, a) => <span style={num}>{money ? fmtWan(a.outputMoney) : a.outputHead.toLocaleString('zh-CN')}</span> },
              { title: money ? '投产比' : `单位投入（元/${unitName}）`, width: 150, align: 'right', render: (_v, a) => <b style={num}>{money ? fmtRoi(a.roi) : fmtYuan(a.unitCost)}</b> },
              { title: '状态', width: 90, render: (_v, a) => <SchemeStatusTag status={a.facts[0].status} /> },
            ]} />
          {pair.length === 2 && compare()}
        </> },
      ]} />
      <Drawer title={open ? `${open.s.basic.name}｜投产分析` : ''} open={!!open} onClose={() => setOpenId(undefined)} size="min(1080px, 96vw)" destroyOnHidden
        extra={open && (open.doc ? <Button onClick={() => nav(`/docs/${open.doc!.id}`)}>{open.doc.status === 'approved' ? '查看评价单' : '打开评价单'}</Button> : can('eval.create') && canOperate(user, open.s.basic.orgId, open.s.basic.channel) ? <Button type="primary" onClick={() => start(open.s.id)}>发起评价</Button> : null)}>
        {open && <>
          <div className="kpi-grid">
            <Kpi label="预算执行率" value={pct(open.m.budgetRate)} hint={`已兑现净额 ${fmtWan(open.m.cost)} / 现行预算 ${fmtWan(open.m.estimate)} 万元`} />
            <Kpi label={`${open.m.targetLabel}达成率`} value={pct(open.m.targetRate)} />
            <Kpi label={open.m.outputLabel} value={outText(open.m)} />
            <Kpi label={open.m.outputUnit === '元' ? '投产比' : `单位投入（元/${open.m.outputUnit}）`} value={open.m.outputUnit === '元' ? fmtRoi(open.m.cost > 0 ? open.m.roi : null) : fmtYuan(open.m.output > 0 && open.m.cost > 0 ? open.m.intensity : null)} />
          </div>
          <div style={{ marginBottom: 12 }}>{open.doc?.status === 'approved' ? <Space size={8}><span>评价等级</span><RatingTag r={open.doc.payload.rating} /><span className="muted">{open.doc.payload.conclusion}</span></Space> : <RatingBasis m={open.m} />}</div>
          <EvalReport schemeId={open.s.id} m={open.m} asOf={open.doc?.createdAt} />
        </>}
      </Drawer>
    </div>
  );
}
