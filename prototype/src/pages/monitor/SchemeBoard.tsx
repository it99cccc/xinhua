import dayjs from 'dayjs';
import { patchParams } from '@/utils/executionNavigation';
import { facts, scopeFacts } from '@/utils/analysis';
import { executionAt, executionBoard, executionDate, executionScheme } from '@/utils/executionView';
import { ExecutionRulePanel, AccrualTasks } from './ExecutionPanels';
import { executionRule } from '@/utils/executionRules';
/** 子方案执行看板：三进度对照、按期次的达成与投入、超预算预测、机构分布（到四级机构）、人员达成与距下一档缺口名单、预警与关联单据 */
import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, DatePicker, Descriptions, Drawer, Empty, Flex, Select, Space, Table, Tabs, Tag, Timeline, Tooltip, Typography } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { useLC } from '@/store/lifecycle';
import { useStore } from '@/store';
import { SchemeStatusTag } from '@/components/common';
import { DocLink, DocStatusTag, DocTypeTag, Kpi, RateBar, Section } from '@/components/lc';
import { pct, yuan } from '@/utils/lc';
import { fmtWan, fmtYuan } from '@/utils/analysis';
import { timeBasis, toCsv, type AlertView, type BoardOrg, type NearRow, type Seg } from '@/utils/monitor';
import { channelDisplayName } from '@/utils/labels';
import { orgName } from '@/mock/library';

const num: React.CSSProperties = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
export const STATE_COLOR = { 待处置: 'red', 处置中: 'orange', 已解除: 'default' } as const;

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

/** 对比条：实际值（色条）与计划值（刻度线），按 max 定比例 */
function PlanBar({ value, plan, extra, max, color, tip }: { value: number; plan: number; extra?: number; max: number; color: string; tip: ReactNode }) {
  const w = (v: number) => `${Math.min(100, (v / Math.max(max, 1)) * 100)}%`;
  return (
    <Tooltip title={tip}>
      <div style={{ position: 'relative', height: 12, background: '#eef0f3', borderRadius: 3 }}>
        {extra != null && extra > value && <div style={{ position: 'absolute', inset: 0, width: w(extra), background: color, opacity: 0.28, borderRadius: 3 }} />}
        <div style={{ position: 'absolute', inset: 0, width: w(value), background: color, borderRadius: 3 }} />
        <i style={{ position: 'absolute', top: -3, left: w(plan), width: 2, height: 18, background: '#111827' }} />
      </div>
    </Tooltip>
  );
}

export function SchemeBoard({ schemeId, views, onClose, onHandle, embedded = false }: { embedded?: boolean; schemeId?: string; views: AlertView[]; onClose: () => void; onHandle: (recId: string) => void }) {
  const nav = useNavigate();
  const { lc: currentLc, today: currentDate, user } = useLC();
  const [sp, setSp] = useSearchParams();
  const today = executionDate(sp.get('asOf'), currentDate);
  const lc = useMemo(() => executionAt(currentLc, today, currentDate), [currentLc, today, currentDate]);
  const { schemes } = useStore();
  const rawRt = lc.runtimes.find((r) => r.schemeId === schemeId);
  const currentScheme = schemes.find(x => x.id === schemeId);
  const s = useMemo(() => currentScheme && (today === currentDate ? currentScheme : executionScheme(currentScheme, schemes, rawRt)), [currentScheme, today, currentDate, schemes, rawRt]);
  const result = useMemo(() => s && rawRt ? executionBoard(lc, s, rawRt, today, user, sp.get('org') ?? undefined) : undefined, [lc, s, rawRt, today, user, sp]);
  const scopeOptions = [...new Set(scopeFacts(facts(currentLc, s ? [s] : [], currentDate), user).map(f => f.org))].map(value => ({ value, label: orgName(value) }));
  const b = result?.board, rt = result?.runtime, scoped = result?.scoped;
  const historical = today < currentDate;
  const setSection = (section: string) => { const p = new URLSearchParams(sp); p.set('section', section); p.delete('rec'); setSp(p, { replace: true }); };
  const [rate, setRate] = useState(0.8);
  const [org, setOrg] = useState<string>();

  if (embedded && (!s || !rt || !b || result?.empty)) return <Empty description={s && !['approved', 'running', 'settling', 'settled', 'evaluated', 'terminated'].includes(s.status) ? '方案尚未完成立项发布，审批通过后展示执行数据' : '所选机构或日期没有本方案执行数据'}>{(sp.get('org') || sp.get('asOf')) && <Button onClick={() => setSp(prev => patchParams(prev, { org: undefined, asOf: undefined }), { replace: true })}>恢复权限范围最新数据</Button>}</Empty>;
  if (!s || !rt || !b) return <Drawer open={!!schemeId} onClose={onClose} size="large" title="执行看板" destroyOnHidden><Empty description="方案不存在或不在查询范围内" /></Drawer>;
  const e = b.e;
  const money = e.targetUnit === '元';
  const tv = (v: number | null | undefined) => (v == null ? '—' : money ? fmtWan(v) : v.toLocaleString('zh-CN'));
  const tu = money ? '万元' : e.targetUnit;
  const ou = e.outputUnit === '元' ? '元' : e.outputUnit;
  const mine = views.filter((v) => v.rec.schemeId === s.id);
  const overRec = mine.find((v) => v.rec.rule === 'overBudget' && v.state !== '已解除');
  const docs = lc.docs.filter((d) => d.schemeIds.includes(s.id)).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  const m = lc.masters.find((x) => x.id === rt.masterId);
  const ahead = e.costRate - e.timeRate, lag = e.timeRate - (e.targetRate ?? 0);
  const cfg = executionRule(lc, rawRt!);

  /* 进度与预测 */
  const segMax = Math.max(1, ...b.segs.flatMap((g) => [g.budgetPlan, g.cost, g.forecast]));
  const actMax = Math.max(1, ...b.segs.flatMap((g) => [g.targetPlan, g.actual]));
  const budgetBars = [
    { k: '现行预算', v: rt.estimate ?? 0, c: '#9ca3af' }, { k: '预算占用', v: rt.occupied, c: '#6b7280' }, { k: '全期预计应兑', v: b.full, c: b.over > 0 ? '#dc2626' : '#1d4ed8' },
    { k: '累计应兑', v: e.cost, c: '#3f6ad8' }, { k: '已预提', v: scoped ? 0 : Math.max(0, rt.accrued), c: '#7aa2f7' }, { k: '已兑现净额', v: rt.settled, c: '#059669' },
  ];
  const barMax = Math.max(1, ...budgetBars.map((x) => x.v));
  const progress = (
    <>
      <div className="kpi-grid">
        <Kpi label="时间进度" value={pct(e.timeRate)} hint={`${s.basic.periodStart} 至 ${s.basic.periodEnd}`} />
        <Kpi label="投入进度" value={pct(e.costRate)} color={ahead > cfg.costAhead ? '#dc2626' : undefined} hint={`累计应兑 ${fmtWan(e.cost)} 万元`} />
        <Kpi label={`${e.targetLabel}达成`} value={e.targetRate == null ? '未设目标' : pct(e.targetRate)} color={e.timeRate > 0.2 && lag > cfg.targetLag ? '#d97706' : undefined} hint={`${tv(e.actual)} / ${tv(e.target)} ${tu}`} />
        <Kpi label="达标人数 / 参与人数" value={`${e.reach.toLocaleString()} / ${e.people.toLocaleString()}`} hint={`达标率 ${pct(e.people ? e.reach / e.people : 0)}`} />
        <Kpi label="已兑现净额" value={fmtWan(rt.settled)} unit="万元" hint={`占预算占用 ${pct(rt.occupied ? rt.settled / rt.occupied : 0)}`} />
      </div>
      <Section title="三项进度对照">
        {[{ k: '时间进度', v: e.timeRate, c: '#9ca3af', d: '' }, { k: '投入进度（累计应兑 ÷ 现行预算）', v: e.costRate, c: ahead > cfg.costAhead ? '#dc2626' : '#1d4ed8', d: `较时间进度 ${ahead >= 0 ? '+' : ''}${(ahead * 100).toFixed(1)} 个百分点` }, { k: `目标达成（${e.targetLabel}）`, v: e.targetRate ?? 0, c: e.timeRate > 0.2 && lag > cfg.targetLag ? '#d97706' : '#059669', d: `较时间进度 ${-lag >= 0 ? '+' : ''}${(-lag * 100).toFixed(1)} 个百分点` }].map((x) => (
          <Flex key={x.k} align="center" gap={12} style={{ marginBottom: 10 }}>
            <span style={{ width: 230, fontSize: 13 }}>{x.k}</span>
            <div style={{ flex: 1 }}><RateBar value={x.v} mark={x.k === '时间进度' ? undefined : e.timeRate} color={x.c} /></div>
            <b style={{ ...num, width: 56, textAlign: 'right' }}>{pct(x.v)}</b>
            <span className="muted" style={{ width: 190 }}>{x.d}</span>
          </Flex>
        ))}
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>竖线为时间进度。投入进度领先时间进度超过 {Math.round(cfg.costAhead * 100)} 个百分点、目标达成落后时间进度超过 {Math.round(cfg.targetLag * 100)} 个百分点时预警。</Typography.Text>
      </Section>
      <Section title={`按${b.segBy}的达成与投入`}>
        <Table<Seg> size="small" rowKey="label" dataSource={b.segs} pagination={false}
          columns={[
            { title: b.segBy === '兑现期次' ? '期次' : '时段', width: 150, render: (_v, g) => <div><b>{g.label}</b><div className="muted">{g.start.slice(5)} 至 {g.end.slice(5)}</div></div> },
            { title: '状态', width: 76, render: (_v, g) => <Tag color={g.state === '进行中' ? 'processing' : g.state === '已结束' ? 'success' : 'default'} style={{ marginInlineEnd: 0 }}>{g.state}</Tag> },
            { title: `${e.targetLabel}（${tu}）`, render: (_v, g) => (
              <div><PlanBar value={g.actual} plan={g.targetPlan} max={actMax} color="#059669" tip={`达成 ${tv(g.actual)} ${tu}，按时间均摊的目标 ${tv(g.targetPlan)} ${tu}`} />
                <div className="muted" style={num}>{g.state === '未开始' ? `目标 ${tv(g.targetPlan)}` : `${tv(g.actual)} / ${tv(g.targetPlan)}　${g.targetPlan ? pct(g.actual / g.targetPlan, 0) : '—'}`}</div></div>) },
            { title: '应兑（万元）', render: (_v, g) => (
              <div><PlanBar value={g.cost} extra={g.forecast} plan={g.budgetPlan} max={segMax} color={g.forecast > g.budgetPlan ? '#dc2626' : '#1d4ed8'} tip={`已发生应兑 ${fmtWan(g.cost)} 万元，本期预计 ${fmtWan(g.forecast)} 万元，按时间均摊的预算 ${fmtWan(g.budgetPlan)} 万元`} />
                <div className="muted" style={num}>{g.state === '未开始' ? `预计 ${fmtWan(g.forecast)}` : g.state === '进行中' ? `${fmtWan(g.cost)}，本期预计 ${fmtWan(g.forecast)}` : fmtWan(g.cost)} / 预算 {fmtWan(g.budgetPlan)}</div></div>) },
            ...(b.segBy === '兑现期次' ? [{ title: '已兑现（元）', width: 150, align: 'right' as const, render: (_v: unknown, g: Seg) => (g.settled != null ? <div><span style={num}>{fmtYuan(g.settled)}</span><div><DocLink doc={g.settleDoc} /></div></div> : <span className="muted">{g.state === '未开始' ? '—' : '未兑现'}</span>) }] : []),
          ]} />
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>色条为已发生数，浅色为本期预计，竖线为按时间均摊的目标或预算；本期预计应兑超过均摊预算时标红。各{b.segBy === '兑现期次' ? '期次' : '时段'}已发生数合计等于方案累计数。</Typography.Text>
      </Section>
      <Section title="全期预计应兑与预算占用">
        {b.over > 0
          ? <Alert type="error" showIcon style={{ marginBottom: 12 }} title={`按当前进度全期应兑预计 ${yuan(b.full)} 元，超出预算占用 ${yuan(b.over)} 元（${pct(b.over / rt.occupied)}）`}
            description={<>{b.overDate ? `预计 ${b.overDate} 累计应兑超过预算占用。` : ''}{rt.targetBudget != null && rt.targetBudget !== rt.estimate ? `变更单已批准变更后预算 ${yuan(rt.targetBudget)} 元，尚未办理预算追加。` : ''}超出部分须办理预算追加，或通过方案变更、终止控制投入。</>}
            action={overRec && <Button size="small" type="primary" onClick={() => onHandle(overRec.rec.id)}>处置预警</Button>} />
          : <Alert type="success" showIcon style={{ marginBottom: 12 }} title={`全期应兑预计 ${yuan(b.full)} 元，在预算占用以内，预计结余 ${yuan(rt.occupied - b.full)} 元`} />}
        {budgetBars.map((x) => (
          <Flex key={x.k} align="center" gap={12} style={{ marginBottom: 8 }}>
            <span style={{ width: 100, fontSize: 13 }}>{x.k}</span>
            <div style={{ flex: 1, height: 12, background: '#f3f4f6', borderRadius: 3 }}><div style={{ width: `${(x.v / barMax) * 100}%`, height: '100%', background: x.c, borderRadius: 3 }} /></div>
            <span style={{ ...num, width: 130, textAlign: 'right' }}>{fmtYuan(x.v)}</span>
          </Flex>
        ))}
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>单位：元。全期预计应兑按方案规则和当前达成进度滚动推算至方案期末。</Typography.Text>
      </Section>
    </>
  );

  /* 机构分布 */
  const ranked = [...b.orgs].sort((x, y) => (x.rank ?? 0) - (y.rank ?? 0));
  const exportOrgs = () => download(`${s.basic.name}-机构执行明细.csv`, toCsv(['排名', '机构', '四级机构', `目标（${e.targetUnit}）`, `达成（${e.targetUnit}）`, '达成率', '累计应兑（元）', '达标人数', '参与人数'],
    ranked.flatMap((o) => [[o.rank ?? '', o.name, '', o.target, o.actual, pct(o.rate), o.cost.toFixed(2), o.reach, o.people], ...(o.children ?? []).map((c) => ['', o.name, c.name, c.target, c.actual, pct(c.rate), c.cost.toFixed(2), c.reach, c.people])])));
  const orgTab = (
    <Section title="机构分布与排名" extra={<Button size="small" icon={<DownloadOutlined />} onClick={exportOrgs}>导出</Button>}>
      {ranked.length > 1 && <Typography.Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 8 }}>达成率最高：{ranked[0].name}（{pct(ranked[0].rate)}）；最低：{ranked[ranked.length - 1].name}（{pct(ranked[ranked.length - 1].rate)}）。低于时间进度 {pct(e.timeRate, 0)} 的机构 {ranked.filter((o) => (o.rate ?? 0) < e.timeRate).length} 家。</Typography.Paragraph>}
      <Table<BoardOrg> size="small" rowKey="key" dataSource={ranked} pagination={false} expandable={{ indentSize: 16 }} scroll={{ x: 'max-content' }}
        columns={[
          { title: '机构', render: (_v, o) => <span>{o.name}{o.level === '四级机构' && <span className="muted">　四级机构</span>}</span> },
          { title: '排名', width: 60, align: 'center', render: (_v, o) => o.rank ?? '' },
          { title: `目标（${tu}）`, width: 110, align: 'right', render: (_v, o) => <span style={num}>{tv(o.target)}</span> },
          { title: `达成（${tu}）`, width: 110, align: 'right', render: (_v, o) => <span style={num}>{tv(o.actual)}</span> },
          { title: '达成率', width: 190, render: (_v, o) => <Flex gap={6} align="center"><div style={{ flex: 1 }}><RateBar value={o.rate ?? 0} mark={e.timeRate} color={(o.rate ?? 0) < e.timeRate ? '#d97706' : '#059669'} /></div><span style={{ ...num, width: 50, textAlign: 'right', fontSize: 12 }}>{pct(o.rate)}</span></Flex> },
          { title: '累计应兑（元）', width: 130, align: 'right', render: (_v, o) => <span style={num}>{fmtYuan(o.cost)}</span> },
          { title: '达标 / 参与（人）', width: 130, align: 'right', render: (_v, o) => <span style={num}>{o.reach.toLocaleString()} / {o.people.toLocaleString()}</span> },
        ]}
        summary={() => <Table.Summary.Row style={{ background: '#fafafa' }}>
          <Table.Summary.Cell index={0}><b>合计</b></Table.Summary.Cell><Table.Summary.Cell index={1} />
          <Table.Summary.Cell index={2} align="right"><b style={num}>{tv(e.target)}</b></Table.Summary.Cell><Table.Summary.Cell index={3} align="right"><b style={num}>{tv(e.actual)}</b></Table.Summary.Cell>
          <Table.Summary.Cell index={4} align="right"><b style={num}>{pct(e.targetRate)}</b></Table.Summary.Cell><Table.Summary.Cell index={5} align="right"><b style={num}>{fmtYuan(e.cost)}</b></Table.Summary.Cell>
          <Table.Summary.Cell index={6} align="right"><b style={num}>{e.reach.toLocaleString()} / {e.people.toLocaleString()}</b></Table.Summary.Cell>
        </Table.Summary.Row>} />
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>{s.basic.targets[0]?.value.kind === 'byOrg' && `各机构目标为方案目标「${s.basic.targets[0].label}」的分机构下达值${s.basic.targets[0].basisNote ? `（目标来源：${s.basic.targets[0].basisNote}）` : ''}，达成率 = 达成 ÷ 目标，与奖励项中的目标达成率同一口径。`}点击机构前的展开标记查看四级机构。达成率条上的竖线为时间进度。</Typography.Text>
    </Section>
  );

  /* 人员达成 */
  const tierMax = Math.max(1, e.people - e.reach, ...b.tiers.map((t) => t.n));
  const orgOptions = [...new Set(b.near.map((x) => x.org))].map((x) => ({ value: x, label: x }));
  const near = b.near.filter((x) => x.rate >= rate && (!org || x.org === org));
  const exportNear = () => download(`${s.basic.name}-距下一档业绩缺口名单.csv`, toCsv(['工号', '姓名', '机构', '营业部', '当前档位', `当前${e.outputLabel}（${ou}）`, '下一档', `下一档门槛（${ou}）`, `缺口（${ou}）`, '距下一档达成率', '达成后增加奖励（元）'],
    near.map((x) => [x.agentCode, x.name, x.org, x.team, x.tier, x.value, x.next, x.threshold, x.gap, pct(x.rate), x.gain])));
  const peopleTab = (
    <>
      <Section title="达标人数">
        <Flex gap={24} wrap>
          <div style={{ minWidth: 220 }}>
            <div className="muted">达标人数 / 参与人数</div>
            <div style={{ fontSize: 22, fontWeight: 600, ...num }}>{e.reach.toLocaleString()} / {e.people.toLocaleString()}</div>
            <div className="muted">达标率 {pct(e.people ? e.reach / e.people : 0)}，临近下一档 {b.near.filter((x) => x.rate >= 0.8).length} 人</div>
          </div>
          <div style={{ flex: 1, minWidth: 320 }}>
            {[{ tier: '未达标', n: e.people - e.reach, c: '#d1d5db' }, ...b.tiers.map((t) => ({ ...t, c: '#3f6ad8' }))].map((t) => (
              <Flex key={t.tier} align="center" gap={10} style={{ marginBottom: 6 }}>
                <span style={{ width: 56, fontSize: 13 }}>{t.tier}</span>
                <div style={{ flex: 1, height: 12, background: '#f3f4f6', borderRadius: 3 }}><div style={{ width: `${(t.n / tierMax) * 100}%`, height: '100%', background: t.c, borderRadius: 3 }} /></div>
                <span style={{ ...num, width: 70, textAlign: 'right' }}>{t.n.toLocaleString()} 人</span>
              </Flex>
            ))}
          </div>
        </Flex>
      </Section>
      <Section title={`距下一档业绩缺口名单（${near.length} 人）`} extra={<Button size="small" icon={<DownloadOutlined />} disabled={!near.length} onClick={exportNear}>导出名单</Button>}>
        <Flex gap={12} align="center" wrap style={{ marginBottom: 10 }}>
          <span style={{ fontSize: 13 }}>临近达成阈值</span>
          <Select aria-label="临近达成阈值" size="small" style={{ width: 190 }} value={rate} onChange={setRate} options={[0.6, 0.7, 0.8, 0.9, 0.95].map((v) => ({ value: v, label: `距下一档达成率 ≥ ${Math.round(v * 100)}%` }))} />
          <Select aria-label="机构" size="small" allowClear placeholder="全部机构" style={{ width: 150 }} value={org} onChange={setOrg} options={orgOptions} />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>距下一档达成率 = 当前业绩 ÷ 下一档门槛。名单可导出后下发机构督导。</Typography.Text>
        </Flex>
        <Table<NearRow> size="small" rowKey="agentCode" dataSource={near} pagination={{ pageSize: 10, hideOnSinglePage: true, size: 'small', showSizeChanger: false }} scroll={{ x: 'max-content' }} locale={{ emptyText: '当前阈值下没有临近下一档的人员' }}
          columns={[
            { title: '工号', dataIndex: 'agentCode', width: 100 }, { title: '姓名', dataIndex: 'name', width: 80 }, { title: '机构', dataIndex: 'org', width: 100 }, { title: '营业部', dataIndex: 'team', width: 110 },
            { title: '当前档位', dataIndex: 'tier', width: 80 },
            { title: `当前${e.outputLabel}（${ou}）`, align: 'right', render: (_v, x) => <span style={num}>{x.value.toLocaleString()}</span> },
            { title: `下一档门槛（${ou}）`, align: 'right', render: (_v, x) => <span style={num}>{x.next}　{x.threshold.toLocaleString()}</span> },
            { title: `缺口（${ou}）`, align: 'right', sorter: (x, y) => x.gap - y.gap, render: (_v, x) => <Typography.Text type="warning" style={num}>{x.gap.toLocaleString()}</Typography.Text> },
            { title: '距下一档达成率', width: 150, sorter: (x, y) => x.rate - y.rate, render: (_v, x) => <Flex gap={6} align="center"><div style={{ flex: 1 }}><RateBar value={x.rate} color="#d97706" /></div><span style={{ ...num, fontSize: 12, width: 44, textAlign: 'right' }}>{pct(x.rate)}</span></Flex> },
            { title: '达成后增加奖励（元）', align: 'right', render: (_v, x) => <span style={num}>{x.gain.toLocaleString()}</span> },
          ]} />
      </Section>
    </>
  );

  /* 预警与单据 */
  const recordTab = (
    <>
      <Section title={`预警与处置记录（${mine.length}）`}>
        <Table<AlertView> size="small" rowKey={(v) => v.rec.id} dataSource={mine} pagination={false} locale={{ emptyText: '本方案没有发生过预警' }}
          columns={[
            { title: '状态', width: 80, render: (_v, v) => <Tag color={STATE_COLOR[v.state]} style={{ marginInlineEnd: 0 }}>{v.state}</Tag> },
            { title: '预警事项', width: 200, render: (_v, v) => <b>{v.rec.title}</b> },
            { title: '触发值 / 阈值', render: (_v, v) => (v.live ? `${v.live.value}（阈值：${v.live.threshold}）` : v.rec.desc) },
            { title: '首次触发', width: 100, render: (_v, v) => v.rec.firstAt.slice(0, 10) },
            { title: '处置', width: 90, render: (_v, v) => `${v.rec.actions.length + v.docs.filter((d) => !v.rec.actions.some((a) => a.docId === d.id)).length} 条` },
            { title: '', width: 60, render: (_v, v) => <a onClick={() => onHandle(v.rec.id)}>{historical || v.state === '已解除' ? '查看' : '处置'}</a> },
          ]} />
      </Section>
      <Section title={`关联单据（${docs.length}）`}>
        <Table size="small" rowKey="id" dataSource={docs} pagination={{ pageSize: 8, hideOnSinglePage: true, size: 'small' }} locale={{ emptyText: '暂无单据' }}
          columns={[
            { title: '单据编号', width: 140, render: (_v, d) => <DocLink doc={d} /> }, { title: '类型', width: 110, render: (_v, d) => <DocTypeTag type={d.type} /> }, { title: '标题', dataIndex: 'title', ellipsis: true },
            { title: '金额（元）', width: 130, align: 'right', render: (_v, d) => <span style={num}>{fmtYuan(d.amount)}</span> }, { title: '状态', width: 90, render: (_v, d) => <DocStatusTag status={d.status} /> }, { title: '发起时间', width: 140, dataIndex: 'createdAt' },
          ]} />
      </Section>
      <Section title="状态变更记录">
        <Timeline style={{ marginTop: 8 }} items={[...rt.events].reverse().slice(0, 12).map((x) => ({ color: 'gray', content: <div>{x.text}<div className="muted">{x.time}{x.user ? `　${x.user}` : ''}</div></div> }))} />
      </Section>
    </>
  );

  const active = ['p', 'o', 'n', 'r'].includes(sp.get('section') ?? '') ? sp.get('section')! : 'p';
  const head = (
    <div style={{ marginBottom: 12 }}>
      <div className="muted">{m ? `${m.name}　` : ''}{orgName(s.basic.orgId)}｜{channelDisplayName(s.basic.channel)}｜{s.basic.periodStart} 至 {s.basic.periodEnd}｜v{s.version}</div>
      <div className="muted">业绩时间口径：{timeBasis(s)}　数据截至 {today}，每日更新（T+1）</div>
    </div>
  );
  const body = b.ledger
    ? <>
      <Alert type="info" showIcon style={{ marginBottom: 12 }} title="本方案按台账登记管理，兑现时导入兑现清单，按实际发生金额结算。" />
      <Descriptions size="small" bordered column={2} style={{ marginBottom: 12 }} items={[
        { key: 'a', label: '登记事项', children: rt.ledger?.item ?? '—' }, { key: 'b', label: '时间进度', children: pct(e.timeRate) },
        { key: 'c', label: '名额 / 单价', children: `${rt.ledger?.quota ?? '—'} / ${yuan(rt.ledger?.unitPrice)} 元` }, { key: 'd', label: '实际名额 / 金额', children: `${rt.ledger?.actualQuota ?? '—'} / ${yuan(rt.ledger?.actualAmount)} 元` },
        { key: 'e', label: '现行预算', children: `${yuan(rt.estimate)} 元` }, { key: 'f', label: '预算占用', children: `${yuan(rt.occupied)} 元` },
      ]} />
      {recordTab}
    </>
    : !b.started ? <><Empty style={{ padding: 32 }} description={`方案将于 ${s.basic.periodStart} 开始执行，开始后展示执行数据`} />{recordTab}</>
      : <Tabs activeKey={active} onChange={setSection} items={[{ key: 'p', label: '进度与预测', children: <>{scoped ? <Alert type="info" title="当前为机构执行份额，期次预测与费用构成仅在方案整体范围展示。" /> : null}{scoped ? <><div className="kpi-grid"><Kpi label="累计应兑" value={fmtWan(e.cost)} unit="万元" /><Kpi label="投入进度" value={pct(e.costRate)} /><Kpi label="目标达成" value={pct(e.targetRate)} /></div>{orgTab}</> : progress}</> }, { key: 'o', label: '机构分布', children: orgTab }, { key: 'n', label: `人员达成（临近 ${b.near.filter((x) => x.rate >= 0.8).length} 人）`, children: peopleTab }, { key: 'r', label: `预警与单据（${mine.filter((v) => v.state !== '已解除').length}）`, children: <>{!historical && <ExecutionRulePanel scheme={s} runtime={rawRt!} />}{recordTab}</> }]} />;

  if (embedded) return <div className="execution-workspace">
    {head}
    <Flex gap={12} wrap align="center" style={{ marginBottom: 16 }}>
      <Typography.Text>执行范围</Typography.Text><Select aria-label="子方案执行机构" allowClear placeholder="权限范围全部机构" style={{ minWidth: 210 }} value={sp.get('org') ?? undefined} options={scopeOptions} onChange={org => setSp(prev => patchParams(prev, { org }), { replace: true })} />
      <Typography.Text>数据截至</Typography.Text><DatePicker aria-label="子方案数据截止日" allowClear={false} value={dayjs(today)} disabledDate={d => d.format('YYYY-MM-DD') > currentDate} onChange={d => setSp(prev => patchParams(prev, { asOf: d?.format('YYYY-MM-DD') }), { replace: true })} />
      <Tag>{channelDisplayName(s.basic.channel)}</Tag>{historical && <Button onClick={() => setSp(prev => patchParams(prev, { asOf: undefined }), { replace: true })}>回到最新数据</Button>}
    </Flex>
    {historical && <Alert style={{ marginBottom: 12 }} type="info" showIcon title={`历史查看：${today}；金额按已留存流水，进度按留存版本测算。方案状态、预警和办理使用当前数据。`} />}
    {mine.some(v => v.state !== '已解除') && <Alert type="warning" showIcon style={{ marginBottom: 12 }} title={`本方案有 ${mine.filter(v => v.state !== '已解除').length} 项未解除预警`} action={<Button onClick={() => setSection('r')}>查看并处置</Button>} />}
    {body}
    {!historical && <AccrualTasks schemeId={s.id} />}
  </div>;
  return (
    <Drawer open onClose={onClose} size="large" styles={{ wrapper: { width: 1120 } }} destroyOnHidden
      title={<Space size={10}><span>{s.basic.name}</span><SchemeStatusTag status={s.status} /></Space>}
      extra={<Button onClick={() => nav(`/archive/${s.id}?tab=exec`)}>方案档案</Button>}>
      {head}
      {body}
    </Drawer>
  );
}
