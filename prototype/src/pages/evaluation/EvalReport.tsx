/**
 * 评估底稿（系统生成）：目标对照、偏差拆解、同类基准、机构分布、奖励项与档位；
 * 评价意见（渠道补充）：评价等级、成效、问题、改进建议、评价结果应用。
 * 评价单正文与“方案评价”页的投产分析抽屉共用。
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Descriptions, Flex, Form, Input, Popover, Radio, Select, Space, Switch, Table, Tag, Typography } from 'antd';
import { CheckCircleFilled, CloseCircleFilled, MinusCircleOutlined } from '@ant-design/icons';
import { useAct, useLC } from '@/store/lifecycle';
import { useStore } from '@/store';
import { RateBar, SchemeLink, Section } from '@/components/lc';
import { BENCHMARK_MIN, benchReady, pct, wan, yuan } from '@/utils/lc';
import { FOLLOW_UPS, FOLLOW_UP_COLOR, RATINGS, RATING_COLOR, RATING_RULES, effOf, evalAnalysis, qty, suggestFollowUp, suggestRating, type Factor } from '@/utils/evaluation';
import { fillEvalDraft, setEvalExtra } from '@/utils/evaluationActs';
import { candidateCheck, templateOfScheme, tplStatus } from '@/utils/schemeLibrary';
import { orgName } from '@/mock/library';
import type { Doc, EvalMetrics } from '@/types/lifecycle';

const num: React.CSSProperties = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const diffColor = (v: number, goodWhenUp: boolean) => (v === 0 ? undefined : (v > 0) === goodWhenUp ? '#059669' : '#dc2626');
const sign = (v: number, text: string) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${text}`;
export const RatingTag = ({ r }: { r?: string }) => (r ? <Tag color={RATING_COLOR[r]} style={{ marginInlineEnd: 0 }}>{r}</Tag> : <span className="muted">—</span>);
const Mark = ({ pass }: { pass: boolean | null }) => (pass == null ? <MinusCircleOutlined style={{ color: '#9ca3af' }} /> : pass ? <CheckCircleFilled style={{ color: '#059669' }} /> : <CloseCircleFilled style={{ color: '#dc2626' }} />);

function FactorTable({ title, unit, factors, total, goodWhenUp }: { title: string; unit: string; factors: Factor[]; total: number; goodWhenUp: boolean }) {
  const fmt = (v: number) => (unit === '元' ? sign(v, yuan(Math.abs(v))) : sign(v, Math.abs(v).toLocaleString('zh-CN')));
  return (
    <Table<Factor> size="small" rowKey="name" dataSource={factors} pagination={false} title={() => <b>{title}</b>}
      columns={[
        { title: '因素', dataIndex: 'name' },
        { title: '立项测算', dataIndex: 'plan', align: 'right', width: 120 },
        { title: '实际', dataIndex: 'actual', align: 'right', width: 120 },
        { title: `影响（${unit}）`, align: 'right', width: 140, render: (_v, f) => <span style={{ ...num, color: diffColor(f.effect, goodWhenUp) }}>{fmt(f.effect)}</span> },
      ]}
      summary={() => <Table.Summary.Row style={{ background: '#fafafa' }}><Table.Summary.Cell index={0} colSpan={3}><b>合计偏差（实际 − 立项）</b></Table.Summary.Cell><Table.Summary.Cell index={3} align="right"><b style={num}>{fmt(total)}</b></Table.Summary.Cell></Table.Summary.Row>} />
  );
}

export function EvalReport({ schemeId, m, asOf }: { schemeId: string; m: EvalMetrics; asOf?: string }) {
  const { lc, today } = useLC();
  const { schemes } = useStore();
  const nav = useNavigate();
  const s = schemes.find((x) => x.id === schemeId);
  const rt = lc.runtimes.find((r) => r.schemeId === schemeId);
  if (!s || !rt) return null;
  const a = evalAnalysis(lc, schemes, s, rt, m, today, asOf);
  const eff = effOf(m);
  const effLabel = a.money ? '投产比（产出 / 投入）' : `单位投入（元/${m.outputUnit}）`;
  const effFmt = (v: number | null) => (v == null ? '—' : a.money ? v.toFixed(2) : yuan(Math.round(v)));
  const tUnit = m.targetLabel === m.outputLabel ? m.outputUnit : m.outputUnit === '元' ? '人' : m.outputUnit;
  type Row = { key: string; item: string; plan: React.ReactNode; actual: React.ReactNode; diff?: React.ReactNode; rate?: React.ReactNode };
  const d = (v: number, unit: string, goodWhenUp: boolean) => <span style={{ color: diffColor(v, goodWhenUp) }}>{sign(v, qty(Math.abs(v), unit))}</span>;
  const rows: Row[] = [
    { key: 'cost', item: '投入', plan: `立项预算 ${wan(a.planBudget)}元`, actual: `已兑现净额 ${wan(a.cost)}元`, diff: d(a.cost - a.planBudget, '元', false), rate: `预算执行率 ${pct(a.planBudget ? a.cost / a.planBudget : null)}` },
    ...(a.curBudget !== a.planBudget ? [{ key: 'cur', item: '　现行预算（含已批准的调整）', plan: `${wan(a.curBudget)}元`, actual: `${wan(a.cost)}元`, diff: d(a.cost - a.curBudget, '元', false), rate: `执行率 ${pct(m.budgetRate)}` }] : []),
    ...(a.trialCost != null ? [{ key: 'trial', item: '　历史数据试算的预计投入', plan: `${wan(a.trialCost)}元`, actual: `${wan(a.cost)}元`, diff: d(a.cost - a.trialCost, '元', false), rate: `${pct(a.trialCost ? a.cost / a.trialCost : null)}` }] : []),
    { key: 'target', item: `目标：${m.targetLabel}`, plan: qty(m.target, tUnit), actual: qty(m.actual, tUnit), diff: m.target != null && m.actual != null ? d(m.actual - m.target, tUnit, true) : '—', rate: `目标达成率 ${pct(m.targetRate)}` },
    ...(m.outputLabel !== m.targetLabel ? [{ key: 'out', item: `核心产出：${m.outputLabel}`, plan: qty(a.planOutput, m.outputUnit), actual: qty(m.output, m.outputUnit), diff: a.planOutput != null ? d(m.output - a.planOutput, m.outputUnit, true) : '—', rate: a.planOutput ? pct(m.output / a.planOutput) : '—' }] : []),
    { key: 'eff', item: effLabel, plan: effFmt(a.planEff), actual: <b>{effFmt(a.eff)}</b>, diff: a.planEff != null && a.eff != null ? <span style={{ color: diffColor(a.eff - a.planEff, a.money) }}>{sign(a.eff - a.planEff, effFmt(Math.abs(a.eff - a.planEff)))}</span> : '—', rate: benchReady(m) ? `同类基准 ${eff.bench}` : m.benchmarkN ? '同类样本不足，不参与判定' : '暂无同类基准' },
    { key: 'people', item: '参与人数', plan: `${a.planPeople.toLocaleString('zh-CN')} 人`, actual: `${a.people.toLocaleString('zh-CN')} 人`, diff: sign(a.people - a.planPeople, `${Math.abs(a.people - a.planPeople)} 人`) },
    { key: 'win', item: '获奖人数', plan: `${a.planWinners.toLocaleString('zh-CN')} 人`, actual: `${a.winners.toLocaleString('zh-CN')} 人`, diff: sign(a.winners - a.planWinners, `${Math.abs(a.winners - a.planWinners)} 人`), rate: `获奖面 ${pct(a.people ? a.winners / a.people : null)}` },
    { key: 'per', item: '人均奖励', plan: `${yuan(Math.round(a.planPer))} 元`, actual: a.per == null ? '—' : `${yuan(Math.round(a.per))} 元`, diff: a.per == null ? '—' : sign(a.per - a.planPer, `${yuan(Math.round(Math.abs(a.per - a.planPer)))} 元`) },
  ];
  const self = { key: 'self', name: <b>{s.basic.name}（本方案）</b>, org: orgName(s.basic.orgId), m, rating: undefined as string | undefined };
  const peerRows = [self, ...a.peers.map((p) => ({ key: p.doc.id, name: p.scheme ? <SchemeLink s={p.scheme} tab="eval" /> : p.doc.title, org: orgName(p.doc.orgId), m: p.m, rating: p.doc.payload.rating }))];
  const maxShare = Math.max(...a.orgs.map((o) => o.share), 0.0001);
  const rewardSpan = (_r: unknown, i?: number) => { const first = a.tiers.findIndex((x) => x.reward === a.tiers[i!].reward); const n = a.tiers.filter((x) => x.reward === a.tiers[i!].reward).length; return { rowSpan: i === first ? n : 0 }; };
  const pulls = (k: string) => a.orgs.filter((o) => o.pull === k).map((o) => o.org);
  return (
    <>
      <Section title="目标对照：立项时与实际" extra={a.master && <Typography.Text type="secondary" style={{ fontSize: 13 }}>所属主方案：<a onClick={() => nav(`/plans/${a.master!.id}`)}>{a.master.name}</a></Typography.Text>}>
        <Table<Row> size="small" rowKey="key" dataSource={rows} pagination={false}
          columns={[
            { title: '对照项', dataIndex: 'item' },
            { title: '立项时', dataIndex: 'plan', align: 'right', width: 190, render: (v) => <span style={num}>{v}</span> },
            { title: '实际', dataIndex: 'actual', align: 'right', width: 190, render: (v) => <span style={num}>{v}</span> },
            { title: '偏差', dataIndex: 'diff', align: 'right', width: 150, render: (v) => <span style={num}>{v ?? '—'}</span> },
            { title: '比率与基准', dataIndex: 'rate', width: 190, render: (v) => v ?? '' },
          ]} />
        <div className="muted" style={{ marginTop: 8 }}>
          实际投入取已兑现净额：已兑现毛额 {yuan(m.gross ?? m.cost)} 元 − 已追回 {yuan(m.clawed ?? 0)} 元 = {yuan(m.cost)} 元。
          {a.money ? `投入强度（投入 / 产出）${m.cost > 0 && m.output > 0 ? pct(m.intensity, 2) : '—'}，与投产比分别列示。` : '产出为人员类指标，只列单位投入，不计算投产比。'}
          {a.master?.targets.length ? `　主方案总目标：${a.master.targets.map((t) => `${t.label} ${qty(t.value, t.unit)}`).join('、')}。` : ''}
          {a.money && a.master?.targets.some((t) => t.unit === '元') ? '　保费产出按主方案期交保费目标与达成、以本子方案预算占主方案的比重分摊，同一主方案下各子方案不重复计算。' : ''}
          {rt.clawed > (m.clawed ?? 0) ? `　评价指标取数后又发生追回 ${yuan(rt.clawed - (m.clawed ?? 0))} 元，方案已兑现净额现为 ${yuan(rt.settled)} 元。` : ''}
        </div>
      </Section>
      <Section title="偏差拆解">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 12 }}>
          <FactorTable title="投入偏差 = 参与面 + 获奖面 + 人均奖励" unit="元" factors={a.costFactors} total={a.cost - a.planBudget} goodWhenUp={false} />
          {a.outputFactors.length > 0 && a.planOutput != null && <FactorTable title={`${m.outputLabel}偏差 = 获奖人数 + 人均产出`} unit={m.outputUnit} factors={a.outputFactors} total={m.output - a.planOutput} goodWhenUp />}
        </div>
        <Alert type="info" showIcon style={{ marginTop: 12 }} title={<span><b>归因结论：</b>{a.attribution}</span>} />
      </Section>
      <Section title={`同类方案基准（同方案子类且同奖励结构，评价已通过 ${a.peers.length} 个）`} extra={a.peers.length > 0 && a.peers.length < BENCHMARK_MIN ? <Typography.Text type="secondary" style={{ fontSize: 13 }}>样本不足 {BENCHMARK_MIN} 个，只作参考，不参与等级判定</Typography.Text> : undefined}>
        {a.peers.length === 0 ? <Typography.Text type="secondary">暂无同方案子类且同奖励结构的已评价方案，本方案评价通过后将作为后续同类方案的基准。</Typography.Text> :
          <Table size="small" rowKey="key" dataSource={peerRows} pagination={false}
            columns={[
              { title: '方案', dataIndex: 'name' },
              { title: '制定机构', dataIndex: 'org', width: 130 },
              { title: '目标达成率', width: 110, align: 'right', render: (_v, r) => pct(r.m.targetRate) },
              { title: '预算执行率', width: 110, align: 'right', render: (_v, r) => pct(r.m.budgetRate) },
              { title: a.money ? '投产比' : `单位投入（元/${m.outputUnit}）`, width: 150, align: 'right', render: (_v, r) => <span style={num}>{effOf(r.m).value}</span> },
              { title: '评价等级', width: 90, render: (_v, r) => (r.key === 'self' ? <span className="muted">本次评价</span> : <RatingTag r={r.rating} />) },
            ]}
            summary={() => <Table.Summary.Row style={{ background: '#fafafa' }}><Table.Summary.Cell index={0} colSpan={4}><b>{a.peers.length < BENCHMARK_MIN ? '同类基准（样本不足，不参与判定）' : '同类基准（不含本方案的均值）'}</b></Table.Summary.Cell><Table.Summary.Cell index={4} align="right"><b style={num}>{eff.bench}</b></Table.Summary.Cell><Table.Summary.Cell index={5} /></Table.Summary.Row>} />}
      </Section>
      {a.orgs.length > 1 && <Section title="机构分布" extra={<Typography.Text type="secondary" style={{ fontSize: 13 }}>{a.money ? '投产比' : '单位投入'}较方案整体{a.money ? '高' : '低'} 10% 以上为拉高，{a.money ? '低' : '高'} 10% 以上为拉低</Typography.Text>}>
        {a.cost > 0 && <div style={{ marginBottom: 8 }}>
          {pulls('拉高').length > 0 && <span>拉高整体的机构：<b>{pulls('拉高').join('、')}</b>　</span>}
          {pulls('拉低').length > 0 && <span>拉低整体的机构：<b>{pulls('拉低').join('、')}</b></span>}
        </div>}
        <Table size="small" rowKey="org" dataSource={a.orgs} pagination={false}
          columns={[
            { title: '机构', dataIndex: 'org' },
            { title: '目标达成率', width: 200, sorter: (x, y) => (x.targetRate ?? 0) - (y.targetRate ?? 0), render: (_v, o) => <Flex gap={8} align="center"><div style={{ flex: 1 }}><RateBar value={Math.min(1, (o.targetRate ?? 0) / 1.3)} color={(o.targetRate ?? 0) >= 1 ? '#059669' : '#1d4ed8'} /></div><span style={{ ...num, width: 54, textAlign: 'right' }}>{pct(o.targetRate)}</span></Flex> },
            { title: '实际投入（元）', width: 140, align: 'right', sorter: (x, y) => x.input - y.input, render: (_v, o) => <span style={num}>{yuan(Math.round(o.input))}</span> },
            { title: '投入占比', width: 150, render: (_v, o) => <Flex gap={8} align="center"><div style={{ flex: 1 }}><RateBar value={o.share / maxShare} color="#94a3b8" /></div><span style={{ ...num, width: 48, textAlign: 'right' }}>{pct(o.share)}</span></Flex> },
            { title: `${m.outputLabel}`, width: 150, align: 'right', render: (_v, o) => <span style={num}>{qty(o.output, m.outputUnit)}</span> },
            { title: a.money ? '投产比' : `单位投入（元/${m.outputUnit}）`, width: 140, align: 'right', sorter: (x, y) => (x.eff ?? 0) - (y.eff ?? 0), render: (_v, o) => <b style={num}>{effFmt(o.eff)}</b> },
            { title: '对整体', width: 80, render: (_v, o) => (a.cost <= 0 || o.eff == null ? '—' : <Tag color={o.pull === '拉高' ? 'green' : o.pull === '拉低' ? 'red' : 'default'} style={{ marginInlineEnd: 0 }}>{o.pull}</Tag>) },
          ]} />
      </Section>}
      <Section title="奖励项与档位" extra={<Typography.Text type="secondary" style={{ fontSize: 13 }}>按已通过兑现单的兑现清单汇总；同一人员多期获奖的，人数计入其最高档位</Typography.Text>}>
        <Table size="small" rowKey="key" dataSource={a.tiers} pagination={false} locale={{ emptyText: '尚无已通过的兑现单' }}
          columns={[
            { title: '奖励项', dataIndex: 'reward', onCell: rewardSpan },
            { title: '档位', dataIndex: 'tier' },
            { title: '获奖人数', width: 100, align: 'right', render: (_v, t) => <span style={num}>{t.winners.toLocaleString('zh-CN')}</span> },
            { title: '人数占比', width: 90, align: 'right', render: (_v, t) => pct(a.winners ? t.winners / a.winners : null) },
            { title: '投入（元）', width: 140, align: 'right', render: (_v, t) => <span style={num}>{yuan(t.amount)}</span> },
            { title: '投入占比', width: 90, align: 'right', render: (_v, t) => (a.cost > 0 ? pct(t.share) : '—') },
            { title: '人均奖励（元）', width: 130, align: 'right', render: (_v, t) => <span style={num}>{t.per == null ? '—' : yuan(Math.round(t.per))}</span> },
            { title: `带动${m.outputLabel}`, width: 150, align: 'right', onCell: rewardSpan, render: (_v, t) => <span style={num}>{qty(t.output, m.outputUnit)}</span> },
          ]}
          summary={() => <Table.Summary.Row style={{ background: '#fafafa' }}><Table.Summary.Cell index={0} colSpan={2}><b>合计</b></Table.Summary.Cell><Table.Summary.Cell index={2} align="right"><b style={num}>{a.winners.toLocaleString('zh-CN')}</b></Table.Summary.Cell><Table.Summary.Cell index={3} /><Table.Summary.Cell index={4} align="right"><b style={num}>{yuan(a.cost)}</b></Table.Summary.Cell><Table.Summary.Cell index={5} /><Table.Summary.Cell index={6} align="right"><b style={num}>{a.per == null ? '—' : yuan(Math.round(a.per))}</b></Table.Summary.Cell><Table.Summary.Cell index={7} align="right"><b style={num}>{qty(m.output, m.outputUnit)}</b></Table.Summary.Cell></Table.Summary.Row>} />
      </Section>
    </>
  );
}

/** 系统建议等级及判定依据 */
export function RatingBasis({ m, compact }: { m: EvalMetrics; compact?: boolean }) {
  const sys = suggestRating(m);
  const rules = (
    <Table size="small" rowKey="rating" pagination={false} style={{ width: 560 }} dataSource={RATING_RULES}
      columns={[{ title: '等级', dataIndex: 'rating', width: 70, render: (v) => <RatingTag r={v} /> }, { title: '判定规则', dataIndex: 'rule' }]} />
  );
  return (
    <div style={{ background: '#f8fafc', border: '1px solid #e5e7eb', borderRadius: 8, padding: '10px 14px' }}>
      <Flex justify="space-between" align="center" wrap gap={8}>
        <Space size={8}><span>系统建议等级</span><RatingTag r={sys.rating} /><span className="muted">{sys.text}</span></Space>
        <Popover title="评价等级判定规则" content={rules} placement="bottomRight"><a>判定规则</a></Popover>
      </Flex>
      {!compact && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '4px 16px', marginTop: 8 }}>
        {sys.basis.map((b) => <div key={b.label}><Mark pass={b.pass} />　{b.label} <b style={num}>{b.value}</b><span className="muted">　{b.note}</span></div>)}
      </div>}
    </div>
  );
}

/** 评价意见与评价结果应用 */
export function EvalOpinion({ doc, editable }: { doc: Doc; editable: boolean }) {
  const { lc } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const nav = useNavigate();
  const [ver, setVer] = useState(0);
  const p = doc.payload; const m = p.metrics!;
  const s = schemes.find((x) => x.id === doc.schemeIds[0]);
  const rt = lc.runtimes.find((r) => r.schemeId === doc.schemeIds[0]);
  const sys = p.sysRating ?? suggestRating(m).rating;
  const sysFollow = suggestFollowUp(p.rating);
  const check = rt ? candidateCheck(rt, { ...doc, status: 'approved' }) : undefined;
  const tpl = lc.templates.find((t) => t.fromSchemeId === doc.schemeIds[0]);
  const from = templateOfScheme(lc, doc.schemeIds[0]);
  const refVersion = from?.refs?.find((r) => r.schemeId === doc.schemeIds[0])?.version;
  const set = (patch: Parameters<typeof setEvalExtra>[2]) => act((c) => setEvalExtra(c, doc.id, patch));
  const fill = (overwrite: boolean) => { if (act((c) => { fillEvalDraft(c, doc.id, overwrite); return true; }, '已带入系统底稿，请补充后提交')) setVer((v) => v + 1); };
  const area = (key: 'conclusion' | 'problems' | 'suggestion', label: string, required?: boolean, hint?: string) => (
    <Form.Item label={label} required={required} extra={hint} style={{ marginBottom: 8 }}>
      <Input.TextArea key={`${key}-${ver}`} aria-label={label} rows={5} maxLength={500} showCount defaultValue={p[key]} onBlur={(e) => { if (e.target.value !== (p[key] ?? '')) set({ [key]: e.target.value }); }} />
    </Form.Item>
  );
  const checks = check && check.items.length > 0 && (
    <Space size={[6, 6]} wrap>{check.items.map((x) => <Tag key={x.key} color={x.pass ? 'green' : 'red'} variant="filled" style={{ marginInlineEnd: 0 }}>{x.label} {x.value}</Tag>)}</Space>
  );
  const loop = (
    <>
      {from && <div>本方案引用自方案库模板「<a onClick={() => nav(`/scheme-library?tpl=${from.id}`)}>{from.name}</a>」（引用版本{refVersion ? ` v${refVersion}` : '未记录'}），评价通过后结果记入该模板的引用记录，作为跨案例检验的依据。</div>}
      {tpl && <div>本方案已萃取为模板「<a onClick={() => nav(`/scheme-library?tpl=${tpl.id}`)}>{tpl.name}</a>」（{tplStatus(tpl)}）。</div>}
    </>
  );
  return (
    <>
      <Section title="评价意见" extra={editable && <Space><Button size="small" onClick={() => fill(false)}>带入系统底稿</Button><Button size="small" type="link" onClick={() => fill(true)}>全部重新生成</Button></Space>}>
        <RatingBasis m={m} />
        {editable ? (
          <Form layout="vertical" style={{ marginTop: 12 }}>
            <Flex gap={16} wrap align="flex-start">
              <Form.Item label="评价等级" style={{ marginBottom: 8 }}><Select aria-label="评价等级" style={{ width: 160 }} value={p.rating} onChange={(v) => set({ rating: v })} options={RATINGS.map((x) => ({ value: x, label: x === sys ? `${x}（系统建议）` : x }))} /></Form.Item>
              {sys && p.rating !== sys && <Form.Item label="调整理由" required style={{ flex: 1, minWidth: 320, marginBottom: 8 }} extra={`评价等级与系统建议等级（${sys}）不一致时须说明理由`}>
                <Input key={`reason-${p.rating}`} aria-label="调整理由" maxLength={200} defaultValue={p.ratingReason} onBlur={(e) => set({ ratingReason: e.target.value })} />
              </Form.Item>}
            </Flex>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
              {area('conclusion', '成效', true)}
              {area('problems', '问题')}
              {area('suggestion', '改进建议')}
            </div>
          </Form>
        ) : (
          <Descriptions size="small" column={1} style={{ marginTop: 12 }} items={[
            { key: 's', label: '方案', children: <SchemeLink s={s} tab="eval" /> },
            { key: 'r', label: '评价等级', children: <Space size={8}><RatingTag r={p.rating} />{sys && p.rating !== sys && <span className="muted">系统建议 {sys}；调整理由：{p.ratingReason || '—'}</span>}</Space> },
            { key: 'c', label: '成效', children: p.conclusion || '—' },
            { key: 'p', label: '问题', children: p.problems || '—' },
            { key: 'g', label: '改进建议', children: p.suggestion || '—' },
          ]} />
        )}
      </Section>
      <Section title="评价结果应用">
        {editable ? (
          <Form layout="vertical">
            <Form.Item label="对后续同类方案的建议" extra={sysFollow ? `系统建议：${sysFollow}` : undefined} style={{ marginBottom: 12 }}>
              <Radio.Group value={p.followUp ?? sysFollow} onChange={(e) => set({ followUp: e.target.value })} options={FOLLOW_UPS.map((x) => ({ value: x, label: x }))} />
            </Form.Item>
            <Form.Item label="是否推荐入方案库" style={{ marginBottom: 4 }} extra={check ? `系统核对：${check.reason}。未达条件仍推荐的，须在入库审核时由审核人判断。` : undefined}>
              <Space size={12} wrap><Switch aria-label="是否推荐入方案库" checked={p.recommend ?? !!check?.ok} onChange={(v) => set({ recommend: v })} checkedChildren="推荐" unCheckedChildren="不推荐" />{checks}</Space>
            </Form.Item>
            {loop}
          </Form>
        ) : (
          <Descriptions size="small" column={1} items={[
            { key: 'f', label: '对后续同类方案的建议', children: p.followUp || sysFollow ? <Tag color={FOLLOW_UP_COLOR[(p.followUp ?? sysFollow)!]} style={{ marginInlineEnd: 0 }}>{p.followUp ?? sysFollow}</Tag> : '待人工判断' },
            { key: 'l', label: '是否推荐入方案库', children: <Space size={10} wrap><span>{(p.recommend ?? !!check?.ok) ? '推荐' : '不推荐'}</span>{checks}{doc.status === 'approved' && !tpl && (p.recommend ?? !!check?.ok) && <a onClick={() => nav('/scheme-library?tab=candidate')}>前往方案库办理萃取</a>}</Space> },
            ...(from || tpl ? [{ key: 'loop', label: '方案库', children: loop }] : []),
          ]} />
        )}
      </Section>
    </>
  );
}
