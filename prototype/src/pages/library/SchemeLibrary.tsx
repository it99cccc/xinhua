/**
 * 方案库：优秀方案模板集合，分总公司方案库（全辖可见可引用）与本机构方案库（本分公司及下辖可见可引用）两级。
 * 模板浏览与引用、入库候选（按公示规则识别）与萃取、入库审核、推荐至总公司方案库与总公司采纳、引用记录与跨案例检验。
 */
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Cascader, Checkbox, Descriptions, Drawer, Empty, Flex, Form, Input, Modal, Segmented, Select, Space, Steps, Table, Tabs, Tag, Timeline, Tooltip, Typography } from 'antd';
import { CheckCircleFilled, CloseCircleFilled, StarFilled, StarOutlined } from '@ant-design/icons';
import { useAct, useLC } from '@/store/lifecycle';
import { useStore } from '@/store';
import { PageHeader } from '@/components/common';
import { DocLink, Kpi, SchemeLink } from '@/components/lc';
import { RatingTag } from '@/pages/evaluation/EvalReport';
import { branchOf, canOperate, pct } from '@/utils/lc';
import { userLabel } from '@/mock/users';
import { effOf } from '@/utils/evaluation';
import { LIB_RULE, LIB_RULE_TEXT, TPL_LEVEL_TEXT, TPL_STATUS_COLOR, adoptTemplate, canAdopt, canExtract, canMaintain, canPromoteReview, canRecommend, canReview, candidates, evidenceOf, inheritParts, lastPromotion, promoteReviewersOf, promotedBy, recommendTemplate, refRows, reviewPromotion, reviewTemplate, reviewersOf, reviseTemplate, setTemplateEnabled, submitTemplate, toggleFavorite, tplLevel, tplOrg, tplStatus, tplUsableBy, tplVisibleTo, verification, type Candidate, type ExtractForm, type RefRow, type TplLevel } from '@/utils/schemeLibrary';
import { ruleSentence } from '@/utils/describe';
import { pickTab } from '@/utils/form';
import { CHANNELS, channelDisplayName, toOptions } from '@/utils/labels';
import { categories, orgName, subCategoryLabel } from '@/mock/library';
import type { Scheme } from '@/types/scheme';
import type { EvalMetrics, Template } from '@/types/lifecycle';

const TABS = ['list', 'candidate', 'review'] as const;
const ORG_TYPES = ['总公司', '分公司', '中支', '支公司'];
const num: React.CSSProperties = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const VERIFY_COLOR: Record<string, string> = { 已通过跨案例检验: 'green', 检验中: 'blue', 待检验: 'default' };
const PROMO_COLOR: Record<string, string> = { 待审核: 'gold', 通过: 'green', 不通过: 'default' };
type PromoRow = { key: string; t: Template; p: NonNullable<Template['promotions']>[number]; last: boolean };
const Mark = ({ pass }: { pass: boolean }) => (pass ? <CheckCircleFilled style={{ color: '#059669' }} /> : <CloseCircleFilled style={{ color: '#dc2626' }} />);
const safeSentences = (s: Scheme) => s.rewards.map((r) => { try { return { name: r.name, text: ruleSentence(r, s) }; } catch { return { name: r.name, text: '规则摘要暂不可用，请在源方案中查看。' }; } });
const Evidence = ({ m, rating }: { m?: EvalMetrics; rating?: string }) => (m ? (
  <Space size={[14, 4]} wrap style={{ fontSize: 13 }}>
    <span>评价等级 <RatingTag r={rating} /></span>
    <span>目标达成率 <b style={num}>{pct(m.targetRate)}</b></span>
    <span>{effOf(m).label} <b style={num}>{effOf(m).value}</b></span>
    <span>预算执行率 <b style={num}>{pct(m.budgetRate)}</b></span>
  </Space>
) : <span className="muted">源方案评价数据未登记</span>);

export default function SchemeLibrary() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const { lc, user, can, visible } = useLC();
  const { schemes } = useStore();
  const act = useAct();
  const tab = pickTab(sp.get('tab'), TABS);
  const openId = sp.get('tpl');
  const setParam = (patch: Record<string, string | undefined>) => { const next = new URLSearchParams(sp); Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k))); setSp(next, { replace: true }); };

  const srcOf = (t: Template) => schemes.find((s) => s.id === t.fromSchemeId);
  // 可见范围：总公司方案库全辖可见；本机构方案库限本分公司及下辖，总公司人员可浏览各分公司的本机构方案库
  const all = lc.templates.filter((t) => tplVisibleTo(t, user, schemes));
  const blocked = !!openId && lc.templates.some((t) => t.id === openId) && !all.some((t) => t.id === openId);
  const hqUser = branchOf(user.orgId) === 'HQ';
  const levelOf = (t: Template) => tplLevel(t, schemes);
  const orgOf = (t: Template) => tplOrg(t, schemes);
  const libText = (lv: TplLevel) => (lv === 'org' && hqUser ? `各分公司${TPL_LEVEL_TEXT.org}` : TPL_LEVEL_TEXT[lv]);
  const promoRows: PromoRow[] = all.flatMap((t) => (t.promotions ?? []).map((p, i, arr) => ({ key: `${t.id}-${i}`, t, p, last: i === arr.length - 1 }))).sort((a, b) => Number(b.p.status === '待审核') - Number(a.p.status === '待审核') || b.p.at.localeCompare(a.p.at));
  const promoPending = promoRows.filter((r) => r.p.status === '待审核');
  const published = all.filter((t) => tplStatus(t) === '已发布');
  const pending = all.filter((t) => tplStatus(t) === '待审核');
  const myReview = pending.filter((t) => canReview(user, t));
  const candidateId = sp.get('scheme');
  const cands = useMemo(() => candidates(lc, visible), [lc, visible]);
  const ver = (t: Template) => verification(lc, schemes, t);

  /* ---------- 浏览与筛选 ---------- */
  const [q, setQ] = useState('');
  const [fCat, setFCat] = useState<string[]>();
  const [fChannel, setFChannel] = useState<string>();
  const [fOrg, setFOrg] = useState<string>();
  const [fFav, setFFav] = useState(false);
  const [fStatus, setFStatus] = useState<string>('已发布');
  const [lib, setLib] = useState<TplLevel>('hq');
  const orgOpts = [...new Set(all.map((t) => branchOf(orgOf(t))))].map((v) => ({ value: v, label: orgName(v) }));
  const libCount = (lv: TplLevel) => published.filter((t) => levelOf(t) === lv).length;
  const list = all.filter((t) => levelOf(t) === lib).filter((t) => {
    const src = srcOf(t);
    const kw = q.trim();
    return (fStatus === '全部' || tplStatus(t) === fStatus)
      && (!kw || [t.name, t.scene, t.highlights, src?.basic.name ?? '', subCategoryLabel(t.subCategory)].some((v) => v.includes(kw)))
      && (!fCat?.length || (fCat[1] ? t.subCategory === fCat[1] : t.subCategory.startsWith(fCat[0])))
      && (!fChannel || (t.channels ?? [t.channel ?? src?.basic.channel]).includes(fChannel as Template['channel']))
      && (!fOrg || branchOf(orgOf(t)) === fOrg)
      && (!fFav || !!t.favorites?.includes(user.orgId));
  }).sort((a, b) => Number(!!b.favorites?.includes(user.orgId)) - Number(!!a.favorites?.includes(user.orgId)) || (b.refs?.length ?? b.uses ?? 0) - (a.refs?.length ?? a.uses ?? 0));
  const refTpl = (t: Template) => nav(`/schemes/new?template=${t.id}`);
  const fav = (t: Template) => act((c) => { toggleFavorite(c, t.id); return true; });

  /* ---------- 萃取向导 ---------- */
  const [wiz, setWiz] = useState<Candidate>();
  const [step, setStep] = useState(0);
  const [form] = Form.useForm<ExtractForm>();
  const keepAmounts = Form.useWatch('keepAmounts', form) as boolean | undefined;
  const startWiz = (c: Candidate) => {
    form.resetFields();
    form.setFieldsValue({ name: `${c.s.basic.name.replace(/^\d{4}年(\d{1,2}月|[一二三四]季度)?/, '').replace(/^[·\s]+/, '')}模板`, channels: [c.s.basic.channel], orgTypes: ['分公司', '中支'], keepAmounts: false, highlights: '', scene: '', cautions: '' });
    setStep(0); setWiz(c);
  };
  const submitWiz = async () => {
    const v = await form.validateFields().catch(() => undefined);
    if (!v || !wiz) return;
    const id = act((c) => submitTemplate(c, wiz.s.id, v), '已提交入库审核');
    if (id) { setWiz(undefined); setParam({ tab: 'review' }); }
  };

  /* ---------- 审核、停用、修订 ---------- */
  const [rev, setRev] = useState<{ t: Template; pass: boolean }>();
  const [comment, setComment] = useState('');
  const doReview = () => { if (rev && act((c) => { reviewTemplate(c, rev.t.id, rev.pass, comment); return true; }, rev.pass ? '已通过，模板已发布' : '已办理：不予入库')) { setRev(undefined); setComment(''); } };
  const [stop, setStop] = useState<Template>();
  const doStop = () => { if (stop && act((c) => { setTemplateEnabled(c, stop.id, false, comment); return true; }, '模板已停用')) { setStop(undefined); setComment(''); } };
  const [edit, setEdit] = useState<Template>();
  const [editForm] = Form.useForm<ExtractForm & { note: string }>();
  const startEdit = (t: Template) => { editForm.resetFields(); editForm.setFieldsValue({ name: t.name, scene: t.scene, highlights: t.highlights, cautions: t.cautions, channels: t.channels, orgTypes: t.orgTypes, keepAmounts: !!t.keepAmounts, note: '' }); setEdit(t); };
  const doEdit = async () => {
    const v = await editForm.validateFields().catch(() => undefined);
    if (!v || !edit) return;
    if (act((c) => { reviseTemplate(c, edit.id, v, v.note); return true; }, '已保存修订')) setEdit(undefined);
  };
  const canEdit = (t: Template) => canMaintain(lc, user, t);

  /* ---------- 推荐至总公司方案库、总公司采纳、推荐审核 ---------- */
  const [promo, setPromo] = useState<{ t: Template; kind: 'recommend' | 'adopt' | 'pass' | 'reject' }>();
  const openPromo = (t: Template, kind: 'recommend' | 'adopt' | 'pass' | 'reject') => { setComment(''); setPromo({ t, kind }); };
  const doPromo = () => {
    if (!promo) return;
    const { t, kind } = promo;
    const done = kind === 'recommend' ? act((c) => { recommendTemplate(c, t.id, comment); return true; }, '已推荐，待总公司审核')
      : kind === 'adopt' ? act((c) => { adoptTemplate(c, t.id, comment); return true; }, '已采纳为总公司方案库模板')
        : act((c) => { reviewPromotion(c, t.id, kind === 'pass', comment); return true; }, kind === 'pass' ? '已通过，模板升为总公司方案库模板' : '已办理：推荐不通过');
    if (done) { setPromo(undefined); setComment(''); }
  };
  const names = (list: { id: string }[]) => list.map((x) => userLabel(x.id)).join('、');
  const promoSign = (t: Template) => { const p = promotedBy(t); return p ? (p.type === '推荐' ? '分公司推荐' : '总公司采纳') : undefined; };

  const explainFields = (withNote?: boolean) => (
    <>
      <Form.Item name="name" label="模板名称" rules={[{ required: true, whitespace: true, message: '请填写模板名称' }]}><Input maxLength={30} showCount /></Form.Item>
      <Form.Item name="scene" label="适配场景" rules={[{ required: true, whitespace: true, message: '请填写适配场景' }]} extra="什么业务目标、什么阶段、什么人群适合用这套规则"><Input.TextArea rows={2} maxLength={200} showCount /></Form.Item>
      <Form.Item name="highlights" label="激励逻辑要点" rules={[{ required: true, whitespace: true, message: '请填写激励逻辑要点' }]} extra="奖励与指标之间的关系：考核什么、怎么分档、档位之间如何取舍"><Input.TextArea rows={2} maxLength={200} showCount /></Form.Item>
      <Form.Item name="cautions" label="使用注意" extra="引用时必须重新核定的参数、容易用错的地方"><Input.TextArea rows={2} maxLength={200} showCount /></Form.Item>
      <Flex gap={16} wrap>
        <Form.Item name="channels" label="适用渠道" style={{ flex: 1, minWidth: 220 }}><Select mode="multiple" options={toOptions(CHANNELS)} /></Form.Item>
        <Form.Item name="orgTypes" label="适用机构类型" style={{ flex: 1, minWidth: 220 }}><Select mode="multiple" options={ORG_TYPES.map((v) => ({ value: v, label: v }))} /></Form.Item>
      </Flex>
      <Form.Item name="keepAmounts" valuePropName="checked" style={{ marginBottom: withNote ? 12 : 0 }}><Checkbox>引用时保留源方案的金额档位（不勾选则逐项标为待核定）</Checkbox></Form.Item>
      {withNote && <Form.Item name="note" label="修订说明" rules={[{ required: true, whitespace: true, message: '请填写修订说明' }]}><Input maxLength={100} /></Form.Item>}
    </>
  );
  const parts = (s: Scheme, keep?: boolean) => {
    const p = inheritParts(s, keep);
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 12 }}>
        <Card size="small" title="可继承内容（引用时带入）">{p.keep.map((x) => <div key={x.key} style={{ marginBottom: 6 }}><b>{x.label}</b><div className="muted">{x.text}</div></div>)}</Card>
        <Card size="small" title="须重填内容（引用时清空并标为待填）">{p.refill.map((x) => <div key={x.key} style={{ marginBottom: 6 }}><b>{x.label}</b><div className="muted">{x.text}</div></div>)}</Card>
      </div>
    );
  };

  /* ---------- 模板详情 ---------- */
  const cur = all.find((t) => t.id === openId);
  const curSrc = cur && srcOf(cur);
  const curVer = cur && ver(cur);
  const srcVisible = (s?: Scheme) => !!s && visible.some((x) => x.id === s.id);
  const refCols = [
    { title: '引用方案', render: (_v: unknown, r: RefRow) => (r.scheme ? (srcVisible(r.scheme) ? <SchemeLink s={r.scheme} tab="eval" /> : r.scheme.basic.name) : <span className="muted">方案已删除</span>) },
    { title: '引用版本', width: 100, render: (_v: unknown, r: RefRow) => r.version ? `v${r.version}` : '未记录' },
    { title: '引用机构', width: 120, render: (_v: unknown, r: RefRow) => orgName(r.orgId) },
    { title: '引用人与时间', width: 250, render: (_v: unknown, r: RefRow) => `${r.by}　${r.at.slice(0, 10)}` },
    { title: '方案进展', width: 100, dataIndex: 'state' },
    { title: '评价等级', width: 90, render: (_v: unknown, r: RefRow) => <RatingTag r={r.rating} /> },
    { title: '目标达成率', width: 100, align: 'right' as const, render: (_v: unknown, r: RefRow) => pct(r.m?.targetRate) },
    { title: '投产比 / 单位投入', width: 150, align: 'right' as const, render: (_v: unknown, r: RefRow) => (r.m ? effOf(r.m).value : '—') },
    { title: '评价单', width: 140, render: (_v: unknown, r: RefRow) => (r.doc ? <DocLink doc={r.doc} /> : '—') },
  ];

  const card = (t: Template) => {
    const src = srcOf(t); const v = ver(t); const st = tplStatus(t); const isFav = !!t.favorites?.includes(user.orgId);
    return (
      <Card key={t.id} size="small" hoverable onClick={() => setParam({ tpl: t.id })} styles={{ body: { display: 'flex', flexDirection: 'column', gap: 8, height: '100%' } }}>
        <Flex justify="space-between" align="flex-start" gap={8}>
          <div>
            <Typography.Text strong style={{ fontSize: 15 }}>{t.name}</Typography.Text>
            <div className="muted">{subCategoryLabel(t.subCategory)}　{(t.channels ?? [t.channel ?? src?.basic.channel ?? '']).filter(Boolean).map((c) => channelDisplayName(c as string)).join('、')}</div>
            <div className="muted">来源机构：{orgName(orgOf(t))}{promoSign(t) ? `（${promoSign(t)}）` : ''}</div>
          </div>
          <Space size={4}>
            {st !== '已发布' && <Tag color={TPL_STATUS_COLOR[st]} style={{ marginInlineEnd: 0 }}>{st}</Tag>}
            {lastPromotion(t)?.status === '待审核' && <Tag color="gold" style={{ marginInlineEnd: 0 }}>已推荐，待总公司审核</Tag>}
            <Tag style={{ marginInlineEnd: 0 }}>v{t.version ?? 1}</Tag>
            <Tooltip title={isFav ? '取消本机构常用' : '设为本机构常用'}><Button type="text" size="small" aria-label="本机构常用" icon={isFav ? <StarFilled style={{ color: '#f59e0b' }} /> : <StarOutlined />} onClick={(e) => { e.stopPropagation(); fav(t); }} /></Tooltip>
          </Space>
        </Flex>
        <div style={{ flex: 1 }}>
          <div><span className="muted">适配场景　</span>{t.scene || '—'}</div>
          <div><span className="muted">激励逻辑　</span>{t.highlights || '—'}</div>
        </div>
        <div style={{ background: '#f8fafc', borderRadius: 6, padding: '6px 10px' }}>
          <div className="muted" style={{ marginBottom: 2 }}>源方案效果</div>
          <Evidence m={evidenceOf(lc, t)?.metrics} rating={evidenceOf(lc, t)?.rating} />
        </div>
        <Flex justify="space-between" align="center" gap={8} wrap>
          <Space size={8} wrap><span>引用 <b>{v.uses}</b> 次</span><span className="muted">引用后评价 {v.ratingText}</span><Tag color={VERIFY_COLOR[v.state]} style={{ marginInlineEnd: 0 }}>{v.state}</Tag></Space>
          {tplUsableBy(t, user, schemes) && can('plan.edit') && <Button size="small" type="primary" onClick={(e) => { e.stopPropagation(); refTpl(t); }}>引用新建</Button>}
        </Flex>
      </Card>
    );
  };

  const [rulesOpen, setRulesOpen] = useState(false);
  return (
    <div className="page">
      <PageHeader title="方案库" desc="评价结果达到入库条件的方案，萃取为模板并经审核后发布到本机构方案库；经推荐或总公司采纳升入总公司方案库后全辖可引用。引用方案的评价结果记回模板。" extra={<Button onClick={() => setRulesOpen(true)}>入库与检验规则</Button>} />
      {blocked && <Alert type="warning" showIcon closable style={{ marginBottom: 12 }} title="该模板不在当前机构可见范围" description="该模板属于其他机构的本机构方案库，当前机构不可查看和引用。可引用总公司方案库和本机构方案库的模板。" onClose={() => setParam({ tpl: undefined })} />}
      <div className="kpi-grid">
        <Kpi label="已发布模板" value={published.length} unit="个" hint={`${TPL_LEVEL_TEXT.hq} ${libCount('hq')} 个，${libText('org')} ${libCount('org')} 个`} onClick={() => { setFStatus('已发布'); setParam({ tab: undefined }); }} />
        <Kpi label="累计引用" value={all.reduce((a, t) => a + (t.refs?.length ?? 0), 0)} unit="次" hint={`引用方案已评价 ${all.reduce((a, t) => a + ver(t).evaluated, 0)} 个`} />
        <Kpi label="已通过跨案例检验" value={published.filter((t) => ver(t).state === '已通过跨案例检验').length} unit="个" hint={`引用方案评价良好及以上满 ${LIB_RULE.verifyGood} 个`} />
        <Kpi label="入库候选" value={cands.filter(canExtract).length} unit="个" hint="已评价、尚未萃取" color={cands.some(canExtract) ? '#d97706' : undefined} onClick={() => setParam({ tab: 'candidate' })} />
        <Kpi label="待入库审核" value={pending.length} unit="个" hint={myReview.length ? `待我审核 ${myReview.length} 个` : undefined} onClick={() => setParam({ tab: 'review' })} />
        <Kpi label="推荐待总公司审核" value={promoPending.length} unit="个" hint={promoPending.some((r) => canPromoteReview(user, r.t)) ? `待我审核 ${promoPending.filter((r) => canPromoteReview(user, r.t)).length} 个` : undefined} color={promoPending.length ? '#d97706' : undefined} onClick={() => setParam({ tab: 'review' })} />
      </div>
      <Tabs activeKey={tab} onChange={(k) => setParam({ tab: k === 'list' ? undefined : k })} items={[
        { key: 'list', label: `模板（${published.length}）`, children: <>
          <Flex gap={12} wrap align="center" style={{ marginBottom: 12 }}>
            <Segmented value={lib} onChange={(v) => setLib(v as TplLevel)} options={(['hq', 'org'] as const).map((lv) => ({ value: lv, label: `${libText(lv)}（${libCount(lv)}）` }))} />
            <span className="muted">{lib === 'hq' ? '全辖可见、可引用。' : hqUser ? '各分公司萃取入库的模板，限来源分公司及下辖引用；采纳为总公司模板后全辖可引用。' : '本分公司萃取入库的模板，本分公司及下辖机构可见、可引用；可推荐至总公司方案库。'}</span>
          </Flex>
          <Flex gap={10} wrap align="center" style={{ marginBottom: 12 }}>
            <Input.Search allowClear aria-label="搜索模板" placeholder="搜索模板名称、适配场景、激励逻辑、源方案" style={{ width: 320 }} value={q} onChange={(e) => setQ(e.target.value)} />
            <Cascader allowClear changeOnSelect placeholder="全部方案大类 / 子类" style={{ width: 230 }} options={categories} value={fCat} onChange={(v) => setFCat(v as string[] | undefined)} />
            <Select allowClear placeholder="全部渠道" style={{ width: 120 }} value={fChannel} onChange={setFChannel} options={toOptions(CHANNELS)} />
            <Select allowClear placeholder="全部来源机构" style={{ width: 150 }} value={fOrg} onChange={setFOrg} options={orgOpts} />
            <Select style={{ width: 120 }} value={fStatus} onChange={setFStatus} options={['已发布', '待审核', '已停用', '全部'].map((v) => ({ value: v, label: v }))} />
            <Checkbox checked={fFav} onChange={(e) => setFFav(e.target.checked)}>本机构常用</Checkbox>
          </Flex>
          {list.length === 0 ? <Empty description="没有符合条件的模板" /> : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(420px, 1fr))', gap: 12 }}>{list.map(card)}</div>}
        </> },
        { key: 'candidate', label: `入库候选（${cands.length}）`, children: <>
          <Alert type="info" showIcon style={{ marginBottom: 12 }} title="评价已审批通过、尚未萃取的方案列入本清单。六项入库条件全部达到的由系统推荐；未全部达到但评价人在评价单中推荐的，也可萃取，由审核人判断。" action={<Button size="small" type="link" onClick={() => setRulesOpen(true)}>查看规则</Button>} />
          {candidateId && <Button size="small" style={{ marginBottom: 8 }} onClick={() => setParam({ scheme: undefined })}>查看全部候选</Button>}
          <Table<Candidate> size="middle" rowKey={(c) => c.s.id} dataSource={candidateId ? cands.filter((c) => c.s.id === candidateId) : cands} pagination={{ pageSize: 10, hideOnSinglePage: true }} scroll={{ x: 'max-content' }} locale={{ emptyText: '暂无入库候选。方案评价审批通过后列入本清单' }}
            columns={[
              { title: '子方案', render: (_v, c) => <div><SchemeLink s={c.s} tab="eval" /><div className="muted">{subCategoryLabel(c.s.basic.subCategory)}　{orgName(c.s.basic.orgId)}</div></div> },
              { title: '评价等级', width: 90, render: (_v, c) => <RatingTag r={c.doc.payload.rating} /> },
              { title: '入库条件核对', render: (_v, c) => <Space size={[6, 6]} wrap>{c.check.items.map((x) => <Tooltip key={x.key} title={x.note}><Tag color={x.pass ? 'green' : 'red'} variant="filled" style={{ marginInlineEnd: 0 }}>{x.label} {x.value}</Tag></Tooltip>)}</Space> },
              { title: '推荐', width: 130, render: (_v, c) => <Space size={4} wrap>{c.check.ok && <Tag color="green" style={{ marginInlineEnd: 0 }}>系统推荐</Tag>}{c.byEvaluator && <Tag color="blue" style={{ marginInlineEnd: 0 }}>评价人推荐</Tag>}{!c.check.ok && !c.byEvaluator && <span className="muted">未达入库条件</span>}</Space> },
              { title: '评价单', width: 140, render: (_v, c) => <DocLink doc={c.doc} /> },
              { title: '操作', width: 110, render: (_v, c) => (canExtract(c) && can('eval.create') && canOperate(user, c.s.basic.orgId, c.s.basic.channel) ? <Button size="small" type="primary" onClick={() => startWiz(c)}>萃取入库</Button> : canExtract(c) ? <span className="muted">由制定机构经办办理</span> : '—') },
            ]} />
        </> },
        { key: 'review', label: `入库与推荐审核（${pending.length + promoPending.length}）`, children: <>
          <Typography.Title level={5} style={{ marginTop: 0 }}>入库审核</Typography.Title>
          <Table<Template> size="middle" rowKey="id" dataSource={all.filter((t) => tplStatus(t) === '待审核' || t.review?.result === '不予入库')} pagination={{ pageSize: 10, hideOnSinglePage: true }} scroll={{ x: 'max-content' }} locale={{ emptyText: '暂无待审核的模板' }}
            columns={[
              { title: '模板', render: (_v, t) => <div><a onClick={() => setParam({ tpl: t.id })}>{t.name}</a><div className="muted">{subCategoryLabel(t.subCategory)}　来源机构：{orgName(orgOf(t))}</div></div> },
              { title: '入库至', width: 130, render: (_v, t) => TPL_LEVEL_TEXT[levelOf(t)] },
              { title: '源方案效果', render: (_v, t) => <Evidence m={evidenceOf(lc, t)?.metrics} rating={evidenceOf(lc, t)?.rating} /> },
              { title: '萃取人与时间', width: 260, render: (_v, t) => `${t.by}　${t.at.slice(0, 10)}` },
              { title: '状态', width: 150, render: (_v, t) => (tplStatus(t) === '待审核' ? <Tag color="gold" style={{ marginInlineEnd: 0 }}>待审核</Tag> : <Tooltip title={t.review?.comment}><Tag style={{ marginInlineEnd: 0 }}>不予入库</Tag></Tooltip>) },
              { title: '操作', width: 190, render: (_v, t) => (tplStatus(t) !== '待审核' ? (canEdit(t) ? <a onClick={() => startEdit(t)}>修订后重新提交</a> : '—') : canReview(user, t) ? <Space><Button size="small" type="primary" onClick={() => { setComment(''); setRev({ t, pass: true }); }}>通过</Button><Button size="small" onClick={() => { setComment(''); setRev({ t, pass: false }); }}>不予入库</Button></Space> : <span className="muted">待{names(reviewersOf(t, lc)) || `${levelOf(t) === 'hq' ? '总公司' : orgName(branchOf(orgOf(t)))}渠道部门负责人`}审核</span>) },
            ]} />
          <Typography.Title level={5} style={{ marginTop: 20 }}>推荐至总公司方案库与总公司采纳</Typography.Title>
          <Table<PromoRow> size="middle" rowKey="key" dataSource={promoRows} pagination={{ pageSize: 10, hideOnSinglePage: true }} scroll={{ x: 'max-content' }} locale={{ emptyText: '暂无推荐或采纳记录' }}
            columns={[
              { title: '模板', render: (_v, r) => <div><a onClick={() => setParam({ tpl: r.t.id })}>{r.t.name}</a><div className="muted">{subCategoryLabel(r.t.subCategory)}　来源机构：{orgName(orgOf(r.t))}</div></div> },
              { title: '方式', width: 70, render: (_v, r) => r.p.type },
              { title: '发起人与时间', width: 250, render: (_v, r) => <div>{r.p.by}<div className="muted">{r.p.at.slice(0, 10)}</div></div> },
              { title: '推荐理由 / 采纳说明', width: 300, render: (_v, r) => <div style={{ whiteSpace: 'normal', minWidth: 240 }}>{r.p.reason}</div> },
              { title: '结果', width: 90, render: (_v, r) => <Tag color={PROMO_COLOR[r.p.status]} style={{ marginInlineEnd: 0 }}>{r.p.status === '待审核' ? '待审核' : r.p.type === '采纳' ? '已采纳' : r.p.status}</Tag> },
              { title: '审核人与意见', width: 280, render: (_v, r) => (r.p.review ? <div style={{ whiteSpace: 'normal', minWidth: 220 }}>{r.p.review.by}<div className="muted">{r.p.review.at.slice(0, 10)}{r.p.review.comment ? `　${r.p.review.comment}` : ''}</div></div> : '—') },
              { title: '操作', width: 170, render: (_v, r) => (r.p.status !== '待审核' ? '—' : canPromoteReview(user, r.t) ? <Space><Button size="small" type="primary" onClick={() => openPromo(r.t, 'pass')}>通过</Button><Button size="small" onClick={() => openPromo(r.t, 'reject')}>不通过</Button></Space> : <span className="muted">待{names(promoteReviewersOf(r.t, lc)) || '总公司对口渠道部门负责人'}审核</span>) },
            ]} />
        </> },
      ]} />

      <Drawer title="入库与检验规则" open={rulesOpen} onClose={() => setRulesOpen(false)} size="large" destroyOnHidden>
        <Typography.Title level={5} style={{ marginTop: 0 }}>一、入库候选的识别</Typography.Title>
        <Table size="small" rowKey="title" pagination={false} dataSource={LIB_RULE_TEXT} columns={[{ title: '条件', dataIndex: 'title', width: 100 }, { title: '标准', dataIndex: 'text' }]} />
        <div className="muted" style={{ margin: '6px 0 16px' }}>六项全部达到的方案由系统推荐入库；未全部达到但评价人在评价单中推荐的，可提交萃取，由审核人判断是否入库。</div>
        <Typography.Title level={5}>二、萃取</Typography.Title>
        <p>由方案制定机构的经办岗位办理。系统从源方案提取可继承内容（方案对象、指标口径、奖励结构与档位关系、约束条款），并列出引用时须重填的内容（方案期间、预算金额、目标值、适用机构、与同期其他方案的关系；金额档位是否保留由萃取人选择）。萃取人填写适配场景、激励逻辑要点、使用注意、适用渠道与机构类型。</p>
        <Typography.Title level={5}>三、入库审核</Typography.Title>
        <p>分公司及下辖机构萃取的模板进入本机构方案库，由本分公司渠道部门负责人审核；总公司萃取的模板直接进入总公司方案库，由总公司渠道部门负责人审核。通过后发布；不予入库须填写意见，萃取人修订后可重新提交。已发布模板可由审核人停用，停用后不可再引用，已引用的方案不受影响。</p>
        <Typography.Title level={5}>四、两级方案库与推荐</Typography.Title>
        <Table size="small" rowKey="k" pagination={false} style={{ marginBottom: 8 }} dataSource={[
          { k: 'hq', lib: TPL_LEVEL_TEXT.hq, see: '全辖', mgr: '总公司渠道部门负责人' },
          { k: 'org', lib: TPL_LEVEL_TEXT.org, see: '本分公司及下辖机构；总公司可浏览，不可直接引用', mgr: '本分公司渠道部门负责人' },
        ]} columns={[{ title: '方案库', dataIndex: 'lib', width: 130 }, { title: '可见与可引用范围', dataIndex: 'see' }, { title: '审核与停用', dataIndex: 'mgr', width: 180 }]} />
        <p>本机构方案库的已发布模板升入总公司方案库有两种方式，除此之外模板不跨机构流动：一是来源机构经办“推荐至总公司方案库”并填写推荐理由，由总公司对口渠道部门负责人审核，通过后升为总公司方案库模板，不通过的保留在本机构方案库并记录意见，可补充后再次推荐；二是总公司经办或部门负责人对分公司已发布模板“采纳为总公司模板”。两种方式均保留来源机构署名和办理记录，升入后由总公司维护。</p>
        <Typography.Title level={5}>五、引用与跨案例检验</Typography.Title>
        <p>引用模板新建子方案时，系统记录“新方案 → 模板”的引用关系。引用方案完成评价后，评价等级、目标达成率、投产比记入模板的引用记录。引用方案中评价为良好及以上的达到 {LIB_RULE.verifyGood} 个，模板标记为“已通过跨案例检验”。</p>
      </Drawer>

      <Drawer title={cur ? cur.name : ''} open={!!cur} onClose={() => setParam({ tpl: undefined })} size="min(1000px, 96vw)" destroyOnHidden
        extra={cur && <Space>
          {canEdit(cur) && <Button onClick={() => startEdit(cur)}>修订</Button>}
          {canReview(user, cur) && tplStatus(cur) === '已发布' && <Button danger onClick={() => { setComment(''); setStop(cur); }}>停用</Button>}
          {canReview(user, cur) && tplStatus(cur) === '已停用' && cur.review?.result !== '不予入库' && <Button onClick={() => act((c) => { setTemplateEnabled(c, cur.id, true); return true; }, '已恢复发布')}>恢复发布</Button>}
          {canRecommend(lc, user, cur) && <Button onClick={() => openPromo(cur, 'recommend')}>推荐至总公司方案库</Button>}
          {canAdopt(lc, user, cur) && <Button onClick={() => openPromo(cur, 'adopt')}>采纳为总公司模板</Button>}
          {canPromoteReview(user, cur) && <Button type="primary" onClick={() => openPromo(cur, 'pass')}>推荐审核通过</Button>}
          {canPromoteReview(user, cur) && <Button onClick={() => openPromo(cur, 'reject')}>不通过</Button>}
          {tplUsableBy(cur, user, schemes) && can('plan.edit') && <Button type="primary" onClick={() => refTpl(cur)}>引用新建子方案</Button>}
        </Space>}>
        {cur && curVer && <>
          <Descriptions size="small" column={2} style={{ marginBottom: 12 }} items={[
            { key: 'st', label: '状态', children: <Space size={6}><Tag color={TPL_STATUS_COLOR[tplStatus(cur)]} style={{ marginInlineEnd: 0 }}>{tplStatus(cur)}</Tag><span>v{cur.version ?? 1}</span></Space> },
            { key: 'lib', label: '所属方案库', children: <Space size={6} wrap><span>{TPL_LEVEL_TEXT[levelOf(cur)]}</span><span className="muted">{levelOf(cur) === 'hq' ? '全辖可引用' : `${orgName(branchOf(orgOf(cur)))}及下辖可引用`}</span></Space> },
            { key: 'cat', label: '方案分类', children: subCategoryLabel(cur.subCategory) },
            { key: 'org', label: '来源机构', children: `${orgName(orgOf(cur))}${promoSign(cur) ? `（${promoSign(cur)}）` : ''}` },
            { key: 'src', label: '源方案', children: curSrc ? (srcVisible(curSrc) ? <SchemeLink s={curSrc} tab="eval" /> : `${curSrc.basic.name}（${orgName(curSrc.basic.orgId)}）`) : '—' },
            { key: 'by', label: '萃取', children: `${cur.by}　${cur.at.slice(0, 10)}` },
            { key: 'ch', label: '适用渠道', children: (cur.channels ?? []).map((c) => channelDisplayName(c)).join('、') || '—' },
            { key: 'ot', label: '适用机构类型', children: cur.orgTypes?.join('、') || '不限' },
            { key: 'scene', label: '适配场景', span: 2, children: cur.scene || '—' },
            { key: 'hl', label: '激励逻辑要点', span: 2, children: cur.highlights || '—' },
            { key: 'ca', label: '使用注意', span: 2, children: cur.cautions || '—' },
            ...(cur.review ? [{ key: 'rv', label: '入库审核', span: 2, children: `${cur.review.result}　${cur.review.by}　${cur.review.at.slice(0, 10)}${cur.review.comment ? `　${cur.review.comment}` : ''}` }] : []),
          ]} />
          {!!cur.promotions?.length && <Card size="small" title="推荐与采纳记录" style={{ marginBottom: 12 }}>
            {cur.promotions.map((p, i) => <div key={i} style={{ marginBottom: i === cur.promotions!.length - 1 ? 0 : 10 }}>
              <Space size={8} wrap><Tag color={PROMO_COLOR[p.status]} style={{ marginInlineEnd: 0 }}>{p.type === '采纳' ? '总公司采纳' : `推荐${p.status === '待审核' ? '，待总公司审核' : p.status}`}</Tag><span>{p.by}　{p.at.slice(0, 10)}</span></Space>
              <div>{p.type === '采纳' ? '采纳说明' : '推荐理由'}：{p.reason}</div>
              {p.review ? <div className="muted">审核：{p.review.by}　{p.review.at.slice(0, 10)}{p.review.comment ? `　${p.review.comment}` : ''}</div>
                : p.status === '待审核' ? <div className="muted">待{names(promoteReviewersOf(cur, lc)) || '总公司对口渠道部门负责人'}审核</div> : null}
            </div>)}
          </Card>}
          <Card size="small" title="效果证据" style={{ marginBottom: 12 }}>
            <div style={{ marginBottom: 6 }}><span className="muted">源方案　</span><Evidence m={evidenceOf(lc, cur)?.metrics} rating={evidenceOf(lc, cur)?.rating} />{evidenceOf(lc, cur)?.docId && <span>　<DocLink doc={lc.docs.find((d) => d.id === evidenceOf(lc, cur)?.docId)} /></span>}</div>
            <div><span className="muted">跨案例检验　</span><Tag color={VERIFY_COLOR[curVer.state]}>{curVer.state}</Tag>{curVer.text}{curVer.avgTargetRate != null && `；引用方案平均目标达成率 ${pct(curVer.avgTargetRate)}`}</div>
          </Card>
          {curSrc && <Card size="small" title="规则摘要（取自源方案）" style={{ marginBottom: 12 }}>
            {safeSentences(curSrc).map((x) => <div key={x.name} style={{ marginBottom: 6 }}><b>{x.name}</b><div>{x.text}</div></div>)}
          </Card>}
          {curSrc && <div style={{ marginBottom: 12 }}>{parts(curSrc, cur.keepAmounts)}</div>}
          <Card size="small" title={`引用记录（${curVer.uses}）`} style={{ marginBottom: 12 }}>
            <Table<RefRow> size="small" rowKey="key" dataSource={refRows(lc, schemes, cur)} pagination={false} scroll={{ x: 'max-content' }} locale={{ emptyText: '尚无方案引用' }} columns={refCols} />
          </Card>
          <Card size="small" title="版本记录">
            <Timeline style={{ marginTop: 8 }} items={(cur.history ?? [{ version: cur.version ?? 1, at: cur.at, by: cur.by, note: '萃取入库' }]).map((h) => ({ content: <div><b>v{h.version}</b>　{h.note}<div className="muted">{h.by}　{h.at}</div></div> }))} />
          </Card>
        </>}
      </Drawer>

      <Modal title={wiz ? `萃取入库：${wiz.s.basic.name}` : ''} open={!!wiz} onCancel={() => setWiz(undefined)} width={920} destroyOnHidden
        footer={<Space>
          <Button onClick={() => setWiz(undefined)}>取消</Button>
          {step > 0 && <Button onClick={() => setStep(step - 1)}>上一步</Button>}
          {step < 2 ? <Button type="primary" onClick={() => setStep(step + 1)}>下一步</Button> : <Button type="primary" onClick={submitWiz}>提交入库审核</Button>}
        </Space>}>
        {wiz && <>
          <Steps size="small" current={step} style={{ margin: '4px 0 16px' }} items={[{ title: '效果证据' }, { title: '继承范围' }, { title: '适配说明' }]} />
          <div style={{ display: step === 0 ? undefined : 'none' }}>
            <Alert type={wiz.check.ok ? 'success' : 'warning'} showIcon style={{ marginBottom: 12 }} title={wiz.check.ok ? '各项入库条件均达到，系统推荐入库。' : `${wiz.check.reason}。评价人已在评价单中推荐，可提交，由审核人判断。`} />
            <Table size="small" rowKey="key" pagination={false} dataSource={wiz.check.items.map((x, i) => ({ ...x, rule: LIB_RULE_TEXT[i]?.text }))}
              columns={[{ title: '条件', dataIndex: 'label', width: 110 }, { title: '入库标准', dataIndex: 'rule' }, { title: '本方案', width: 130, render: (_v, x) => <span style={num}>{x.value}{x.note ? <div className="muted">{x.note}</div> : null}</span> }, { title: '核对', width: 60, align: 'center', render: (_v, x) => <Mark pass={x.pass} /> }]} />
            <div className="muted" style={{ marginTop: 8 }}>评价成效：{wiz.doc.payload.conclusion || '—'}</div>
          </div>
          <div style={{ display: step === 1 ? undefined : 'none' }}>
            {parts(wiz.s, keepAmounts)}
            <Card size="small" title="规则摘要" style={{ marginTop: 12 }}>{safeSentences(wiz.s).map((x) => <div key={x.name} style={{ marginBottom: 6 }}><b>{x.name}</b><div>{x.text}</div></div>)}</Card>
          </div>
          <div style={{ display: step === 2 ? undefined : 'none' }}>
            <Alert type="info" showIcon style={{ marginBottom: 12 }} title={branchOf(wiz.s.basic.orgId) === 'HQ' ? `提交后进入${TPL_LEVEL_TEXT.hq}的入库审核，由总公司渠道部门负责人审核，通过后全辖可引用。` : `提交后进入${TPL_LEVEL_TEXT.org}的入库审核，由${orgName(branchOf(wiz.s.basic.orgId))}渠道部门负责人审核，通过后${orgName(branchOf(wiz.s.basic.orgId))}及下辖机构可引用；发布后可推荐至总公司方案库。`} />
            <Form form={form} layout="vertical">{explainFields()}</Form>
          </div>
        </>}
      </Modal>

      <Modal title={rev ? `${rev.pass ? '入库审核通过' : '不予入库'}：${rev.t.name}` : ''} open={!!rev} onCancel={() => setRev(undefined)} onOk={doReview} okText="确定" cancelText="取消" destroyOnHidden>
        <Input.TextArea aria-label="审核意见" rows={3} maxLength={200} showCount placeholder={rev?.pass ? '审核意见（选填）' : '审核意见（必填）'} value={comment} onChange={(e) => setComment(e.target.value)} />
      </Modal>
      <Modal title={promo ? `${{ recommend: '推荐至总公司方案库', adopt: '采纳为总公司模板', pass: '推荐审核通过', reject: '推荐审核不通过' }[promo.kind]}：${promo.t.name}` : ''} open={!!promo} onCancel={() => setPromo(undefined)} onOk={doPromo}
        okText={promo ? { recommend: '提交推荐', adopt: '确认采纳', pass: '通过', reject: '不通过' }[promo.kind] : '确定'} cancelText="取消" width={600} destroyOnHidden>
        {promo && <>
          <Descriptions size="small" column={1} style={{ marginBottom: 8 }} items={[
            { key: 'org', label: '来源机构', children: orgName(orgOf(promo.t)) },
            { key: 'ev', label: '源方案效果', children: <Evidence m={evidenceOf(lc, promo.t)?.metrics} rating={evidenceOf(lc, promo.t)?.rating} /> },
            { key: 'ver', label: '引用情况', children: ver(promo.t).text },
            ...(promo.kind === 'pass' || promo.kind === 'reject' ? [{ key: 'rs', label: '推荐理由', children: `${lastPromotion(promo.t)?.reason ?? '—'}（${lastPromotion(promo.t)?.by ?? ''}）` }] : []),
          ]} />
          <div className="muted" style={{ marginBottom: 8 }}>{{
            recommend: `提交后由${names(promoteReviewersOf(promo.t, lc)) || '总公司对口渠道部门负责人'}审核。通过后模板升为总公司方案库模板，全辖可引用，保留来源机构署名，此后由总公司维护；不通过的保留在本机构方案库。`,
            adopt: '采纳后模板升为总公司方案库模板，全辖可引用，保留来源机构署名，此后由总公司维护。',
            pass: '通过后模板升为总公司方案库模板，全辖可引用，保留来源机构署名，此后由总公司维护。',
            reject: '不通过的模板保留在本机构方案库，来源机构可补充后再次推荐。',
          }[promo.kind]}</div>
          <Input.TextArea aria-label="办理意见" rows={3} maxLength={200} showCount value={comment} onChange={(e) => setComment(e.target.value)}
            placeholder={{ recommend: '推荐理由（必填）：适用于哪些机构和场景、验证效果', adopt: '采纳说明（必填）', pass: '审核意见（选填）', reject: '审核意见（必填）' }[promo.kind]} />
        </>}
      </Modal>
      <Modal title={stop ? `停用模板：${stop.name}` : ''} open={!!stop} onCancel={() => setStop(undefined)} onOk={doStop} okText="停用" okButtonProps={{ danger: true }} cancelText="取消" destroyOnHidden>
        <div style={{ marginBottom: 8 }}>停用后不可再引用，已引用的方案不受影响。</div>
        <Input.TextArea aria-label="停用原因" rows={3} maxLength={200} showCount placeholder="停用原因（必填）" value={comment} onChange={(e) => setComment(e.target.value)} />
      </Modal>
      <Modal title={edit ? `修订模板：${edit.name}` : ''} open={!!edit} onCancel={() => setEdit(undefined)} onOk={doEdit} okText="保存修订" cancelText="取消" width={720} destroyOnHidden>
        {edit && !canReview(user, edit) && <Alert type="info" showIcon style={{ marginBottom: 12 }} title="修订后版本号递增，并重新进入入库审核；审核通过前不可引用。" />}
        <Form form={editForm} layout="vertical">{explainFields(true)}</Form>
      </Modal>
    </div>
  );
}
