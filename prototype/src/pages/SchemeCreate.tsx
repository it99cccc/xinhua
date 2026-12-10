import { issuingLevel } from '@/mock/library';
/**
 * P02 新建方案
 * 四种方式：空白创建 / 沿用已有方案的共用设置 / 完整复制 / 引用方案库模板。
 * 引用方案库模板：带入模板源方案的可继承内容，清空须重填内容并登记待填事项，记录“新方案 → 模板”的引用关系（utils/schemeLibrary.ts）。
 * 本页只填写名称、分类、期间，其余内容在方案工作区中按步骤完成。
 * 复制、沿用：时间节点、兑现窗口、奖励项指定统计期间、指标单独统计期间、条件中的日期按新方案期间预填
 *            （与原期间起止相同的日期对应新期间起止；起日日号相同时按整月平移；其余按天数平移），
 *            并登记为待核对（Scheme.copyReview）；完整复制保留原方案仍待明确的事项；关联文件与附件默认不带入。
 * 权限与范围：无方案编辑权限（plan.edit）时显示无权限结果页。
 *   复制、沿用的来源方案：本机构及下辖的方案，加总公司下发给本机构执行的方案（utils/copyScope.ts copyOrigin），不含变更草稿；其他机构的方案不能作为来源。
 *   方案库模板：总公司方案库全辖可引用，本机构方案库限本分公司及下辖（utils/schemeLibrary.ts tplUsableBy）。
 * 空白创建：对象类型为个人时预置“离职/解约 → 未兑现部分不予兑现”。
 */
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, App, Button, Card, Cascader, Checkbox, DatePicker, Form, Grid, Input, Radio, Result, Segmented, Select, Space, Table, Tag } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { FileAddOutlined, CopyOutlined } from '@ant-design/icons';
import type { Scheme } from '@/types/scheme';
import { useAct, useLC } from '@/store/lifecycle';
import { userLabel } from '@/mock/users';
import { attachScheme, BizError, createMaster } from '@/utils/engine';
import { canOperate, orgLevel } from '@/utils/lc';
import { PageHeader, SchemeStatusTag } from '@/components/common';
import { ruleCategories, setSchemeCategory, orgName, subCategoryLabel } from '@/mock/library';
import { newId } from '@/components/ConditionBuilder';
import { makeDateShifter, prefillCopiedDates } from '@/utils/checks';
import { dataAvailability } from '@/utils/dataReadiness';
import { ChannelRoutingFields } from '@/components/ChannelRoutingFields';
import { channelRouting } from '@/utils/channelRouting';
import { CHANNELS, channelDisplayName, CROSS_SCHEME_RELATIONS, labelOf, PRESET_LEAVE_CLAWBACK, toOptions } from '@/utils/labels';
import { COPY_ORIGIN_DENIED, COPY_ORIGIN_TEXT, copyOrigin, copyScopeReview, isCopySource, newMasterScope, scopeChanged } from '@/utils/copyScope';
import { useStore } from '@/store';
import { TPL_LEVEL_TEXT, applyTemplate, evidenceOf, inheritParts, promotedBy, recordTemplateRef, tplLevel, tplOrg, tplStatus, tplUsableBy, verification, type TplLevel } from '@/utils/schemeLibrary';
import { effOf } from '@/utils/evaluation';
import { pct } from '@/utils/lc';
import type { Template } from '@/types/lifecycle';

export default function SchemeCreate() {
  const { message } = App.useApp();
  const compact = Grid.useBreakpoint().md === false;

  const { lc, user, can, visible } = useLC();
  const act = useAct();
  const masters = lc.masters.filter((m) => canOperate(user, m.orgId, m.channel));
  const nav = useNavigate();
  const [sp] = useSearchParams();
  // 来源方案：本机构及下辖的方案，加总公司下发给本机构执行的方案；不含变更草稿
  const kindByScheme = new Map(lc.runtimes.map((runtime) => [runtime.schemeId, runtime.kind]));
  const sources = visible.filter((scheme) => isCopySource(scheme, kindByScheme.get(scheme.id)) && !!copyOrigin(user, scheme));
  const [query, setQuery] = useState('');
  const matches = sources.filter((s) => [s.basic.name, s.code, orgName(s.basic.orgId)].some((v) => v.includes(query.trim())));
  const requestedCopy = sp.get('copy');
  const copyFrom = sources.find((x) => x.id === requestedCopy);
  // 方案库模板：总公司方案库全辖可引用，本机构方案库限本分公司及下辖；规则内容取模板的源方案
  const { schemes: allSchemes } = useStore();
  const copyTarget = requestedCopy && !copyFrom ? allSchemes.find((x) => x.id === requestedCopy) : undefined;
  const copyDenied = !!copyTarget && !copyOrigin(user, copyTarget);
  const templates = lc.templates.filter((t) => tplUsableBy(t, user, allSchemes) && allSchemes.some((s) => s.id === t.fromSchemeId));
  const requestedTpl = sp.get('template');
  const tplTarget = requestedTpl ? lc.templates.find((t) => t.id === requestedTpl) : undefined;
  const tplDenied = !!requestedTpl && !templates.some((t) => t.id === requestedTpl);
  const levelOf = (t: Template) => tplLevel(t, allSchemes);
  const tplCount = (lv: TplLevel) => templates.filter((t) => levelOf(t) === lv).length;
  const [tplLib, setTplLib] = useState<TplLevel>(() => { const t = templates.find((x) => x.id === requestedTpl); return t ? levelOf(t) : tplCount('hq') || !tplCount('org') ? 'hq' : 'org'; });
  const [tplId, setTplId] = useState<string | undefined>(templates.find((t) => t.id === requestedTpl)?.id);
  const tpl = templates.find((t) => t.id === tplId);
  const tplSource = allSchemes.find((s) => s.id === tpl?.fromSchemeId);
  const [mode, setMode] = useState<'blank' | 'shared' | 'copy' | 'tpl'>(requestedTpl ? 'tpl' : requestedCopy ? 'copy' : 'blank');
  const [src, setSrc] = useState<string | undefined>(copyFrom?.id);
  const [withFiles, setWithFiles] = useState(false);
  const [newChannel, setNewChannel] = useState<Scheme['basic']['channel']>();
  const [form] = Form.useForm();
  const source = mode === 'tpl' ? tplSource : sources.find((x) => x.id === src);
  const selectedMaster = Form.useWatch('master', form) as string | undefined;
  const creatingMaster = selectedMaster === '__new';
  const sourceChannel = mode === 'blank' ? undefined : source?.basic.channel;
  const newScope = newMasterScope(user, newChannel, sourceChannel);
  const parent = masters.find(({ id }) => id === selectedMaster);
  const destination = creatingMaster ? newScope : parent;
  const changingScope = mode !== 'blank' && source && destination && scopeChanged(source.basic, destination);
  const openSourceNotes = mode === 'copy' ? source?.pending.filter((item) => !item.resolved).length ?? 0 : 0;

  if (!can('plan.edit')) {
    return <Result status="403" title="无权限" subTitle="当前岗位没有方案配置与立项发起权限，如需办理请联系系统管理员。" extra={<Button onClick={() => nav('/plans')}>返回方案中心</Button>} />;
  }
  const create = (v: Record<string, unknown>) => {
    if (mode !== 'blank' && !source) return;
    if (!ruleCategories.some((cat) => cat.children.some((sub) => sub.value === (v.cat as string[])?.[1]))) return;
    const periodStart = v.periodStart as Dayjs;
    const periodEnd = v.periodEnd as Dayjs;
    if (!periodStart?.isValid() || !periodEnd?.isValid()) return;
    if (periodEnd.isBefore(periodStart, 'day')) return;
    const id = newId('S-');
    const base: Scheme = mode !== 'blank' && source ? structuredClone(source) : {
      id, code: '', status: 'draft', version: 1, updatedAt: '', updatedBy: '',
      basic: { name: '', category: 'BD', subCategory: '', channel: user.channel ?? '个险', initiatorLevel: issuingLevel(user.orgId), orgId: user.orgId, undertake: '01', periodStart: null, periodEnd: null, milestones: [], budgetSubject: null, budgetAmount: null, targets: [], orgBasis: 'latest' },
      participants: { objectType: 'person', scopes: [{ id: 'self', relation: 'self' }], orgScope: [], population: { mode: 'rule' }, eligibility: { id: newId('g'), logic: 'and', items: [] } },
      measures: [], rewards: [],
      // 兑现方式、预算超出时处理、与同期其他方案的关系均为必选，不预填；计税为方案级默认值，由经办人确认
      settlement: { method: null, channels: [], tax: '合并佣金计税', taxConfirmed: false, evidence: [], schemeCap: { enabled: false, base: 'budget', overflow: null }, relations: [], crossSchemePolicy: null, crossScheme: [], clawbacks: [] },
      pending: [],
    };
    delete base.basic.savedBudgetAmount;
    if (mode === 'blank' && base.participants.objectType !== 'org') {
      base.settlement.clawbacks.push({ id: newId('cb'), ...PRESET_LEAVE_CLAWBACK, preset: true });
    }
    if (mode === 'shared') {
      // 只沿用共用设置：清空奖励项及依赖奖励项的设置，保留对象、条件、指标口径、兑现与控制
      base.rewards = []; base.basic.targets = []; base.basic.qualitativeTarget = undefined; base.basic.noTarget = false; base.basic.noTargetReason = undefined;
      base.basic.budgetAmount = null; base.basic.budgetUnlimited = false; base.basic.budgetUnlimitedReason = undefined; base.basic.budgetSplit = undefined;
      base.settlement.relations = []; base.settlement.schemeCap.priorityRewardIds = [];
      delete base.settlement.recipientArrangements;
      base.settlement.schemeCap.enabled = false;
      const previousRelations = base.settlement.crossSchemePolicy === 'specified' ? base.settlement.crossScheme
        .filter((relation) => relation.schemeName.trim())
        .map((relation) => `「${relation.schemeName}」${labelOf(CROSS_SCHEME_RELATIONS, relation.relation)}`) : [];
      base.pending = previousRelations.length ? [{
        id: newId('p'), path: 'settlement.crossScheme', kind: 'business',
        text: `来源方案曾登记${previousRelations.join('、')}。请按本方案期间及适用范围重新确认同期方案关系。`,
      }] : [];
      base.settlement.crossSchemePolicy = null;
      base.settlement.crossScheme = [];
    }
    if (base.settlement.schemeCap.carryover) {
      delete base.settlement.schemeCap.carryover;
      base.pending.push({ id: newId('p'), path: 'settlement.schemeCap', kind: 'business',
        text: '来源方案曾使用前序方案结余。请按本方案的预算和期间重新核对是否需要登记这项规则。' });
    }
    const [cat, sub] = (v.cat as string[]) ?? [];
    const oldStart = base.basic.periodStart;
    const oldEnd = base.basic.periodEnd;
    base.id = id; base.status = 'draft'; base.version = 1;
    base.code = '（提交立项时生成）';
    base.basic.name = String(v.name).trim();
    if (cat) setSchemeCategory(base.basic, cat as Scheme['basic']['category'], sub);
    base.basic.periodStart = periodStart.format('YYYY-MM-DD');
    base.basic.periodEnd = periodEnd.format('YYYY-MM-DD');
    if (mode !== 'blank') {
      // 固定日期（含条件中的日期）按新方案期间预填，逐项确认后方可提交；关联文件与附件默认不带入
      prefillCopiedDates(base, makeDateShifter({ start: oldStart, end: oldEnd }, { start: base.basic.periodStart, end: base.basic.periodEnd }));
      if (!withFiles) base.source = undefined;
      if (source) base.copyScope = { source: { orgId: source.basic.orgId, channel: source.basic.channel }, mode: mode === 'tpl' ? 'copy' : mode };
      if (mode === 'copy') base.pending = base.pending.filter((item) => !item.resolved);
      delete base.submittedAt;
      delete base.submitNote;
      delete base.submitNoteCheckKey;
      delete base.change;
      delete base.participants.savedOrgSettings;
      delete base.savedObjectScopes;
      delete base.rewardStandardDrafts;
      delete base.rewardPeriodicDrafts;
      delete base.rewardPeriodModeDrafts;
      delete base.rewardCoefficientDrafts;
      delete base.rewardInstallmentDrafts;
      delete base.savedSettlementChannels;
    }
    const tplTodo = mode === 'tpl' && tpl ? applyTemplate(base, tpl) : [];
    const masterId = v.master as string;
    if (mode !== 'copy' || base.basic.parentObjective?.masterId !== masterId) delete base.basic.parentObjective;
    delete base.basic.sharedBudget;
    const created = act((c) => {
      base.updatedBy = userLabel(c.user.id);
      base.updatedAt = c.now;
      const m = masterId === '__new' ? undefined : c.w.lc.masters.find((x) => x.id === masterId);
      if (!m && masterId !== '__new') throw new BizError('所选主方案已不可用，请重新选择。');
      const scope = m ?? newMasterScope(c.user, newChannel, sourceChannel);
      if (!canOperate(c.user, scope.orgId, scope.channel)) throw new BizError('所选归属超出当前岗位办理范围，请重新选择主方案。');
      const level = orgLevel(scope.orgId);
      base.basic.orgId = scope.orgId;
      base.basic.channel = scope.channel;
      base.basic.initiatorLevel = level === '总公司' || level === '中支' || level === '支公司' ? level : '分公司';
      if ((mode === 'shared' || mode === 'copy') && source && !copyOrigin(c.user, source)) throw new BizError(COPY_ORIGIN_DENIED);
      if (mode === 'tpl' && tpl && !tplUsableBy(tpl, c.user, c.w.schemes)) throw new BizError('该模板属于其他机构的本机构方案库或已停用，不能引用。');
      c.w.schemes.unshift(base);
      const mid = m?.id ?? createMaster(c, { name: base.basic.name, orgId: base.basic.orgId, channel: base.basic.channel, channelRouting:channelRouting(base.basic.channel,v.newbusinessLine as string | undefined,v.newchannelConfirmation as string | undefined), periodStart: periodStart.format('YYYY-MM-DD'), periodEnd: periodEnd.format('YYYY-MM-DD'), goal: '' });
      attachScheme(c, id, mid);
      if (mode === 'tpl' && tpl) recordTemplateRef(c, tpl.id, id);
      return id;
    });
    if (!created) return;
    const scopeReview = copyScopeReview(base);
    const toReview = mode === 'copy'
      ? (base.copyReview ?? []).filter((key) => !key.startsWith('copiedList.')).length
        + dataAvailability(base).inputs.filter(({ copiedPending }) => copiedPending).length
        + Number(scopeReview?.budget ?? false) + Number(scopeReview?.audience ?? false)
      : 0;
    message.success(mode === 'tpl' ? `已按模板生成方案草稿；${tplTodo.length} 项待填` : mode === 'blank' ? '已创建方案草稿'
      : mode === 'shared' ? '已沿用共用设置，请补充预算、奖励项和同期方案关系'
        : `已复制为新方案草稿${toReview ? `；${toReview} 项待核对` : ''}`);
    nav(`/schemes/${id}/basic`);
  };

  return (
    <div className="page" style={{ maxWidth: 1100 }}>
      <PageHeader title="新建子方案" desc="草稿随所属主方案提交立项。" />
      <Card size="small" style={{ marginBottom: 12 }}>
        <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)} style={{ width: '100%' }}>
          <div className="scheme-create-modes" style={compact ? undefined : { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            <label className={`mode-card ${mode === 'blank' ? 'active' : ''}`}><Radio value="blank" /> <b><FileAddOutlined /> 空白创建</b><div className="mode-desc">从空白方案开始配置</div></label>
            <label className={`mode-card ${mode === 'shared' ? 'active' : ''}`}><Radio value="shared" /> <b><CopyOutlined /> 沿用已有方案的共用设置</b><div className="mode-desc">沿用对象、指标和兑现设置，重新配置奖励项。</div></label>
            <label className={`mode-card ${mode === 'copy' ? 'active' : ''}`}><Radio value="copy" /> <b><CopyOutlined /> 完整复制已有方案</b><div className="mode-desc">沿用奖励项和档位，可调整期间与金额。</div></label>
            <label className={`mode-card ${mode === 'tpl' ? 'active' : ''}`}><Radio value="tpl" /> <b><CopyOutlined /> 引用方案库模板</b><div className="mode-desc">带入经评价验证的规则结构，重填期间、预算、目标与机构。</div></label>
          </div>
        </Radio.Group>
        {mode === 'tpl' && <>
          {tplDenied && <Alert type="warning" showIcon style={{ marginTop: 12 }}
            title="链接指向的模板当前不能引用"
            description={!tplTarget ? '该模板不存在，请从下方列表选择。' : tplStatus(tplTarget) !== '已发布' ? '该模板尚未发布或已停用，请从下方列表选择。' : '该模板属于其他机构的本机构方案库。可引用总公司方案库和本机构方案库的模板，请从下方列表选择。'} />}
          <Segmented style={{ marginTop: 16 }} value={tplLib} onChange={(v) => setTplLib(v as TplLevel)}
            options={(['hq', 'org'] as const).map((lv) => ({ value: lv, label: `${TPL_LEVEL_TEXT[lv]}（${tplCount(lv)}）` }))} />
          <div className="muted" style={{ marginTop: 6 }}>{tplLib === 'hq' ? '总公司方案库的模板全辖可引用。' : '本机构方案库的模板由本分公司萃取，本分公司及下辖机构可引用。'}</div>
          <Table<Template> style={{ marginTop: 8 }} size="small" rowKey="id" pagination={{ pageSize: 5, hideOnSinglePage: true }} dataSource={templates.filter((t) => levelOf(t) === tplLib)} locale={{ emptyText: `${TPL_LEVEL_TEXT[tplLib]}暂无可引用的模板` }}
            rowSelection={{ type: 'radio', selectedRowKeys: tplId ? [tplId] : [], onChange: (k) => { const id = String(k[0]); setTplId(id); const s = allSchemes.find((x) => x.id === templates.find((x) => x.id === id)?.fromSchemeId); form.setFieldsValue({ cat: [s?.basic.category, s?.basic.subCategory] }); } }}
            columns={[
              { title: '模板', render: (_v, x) => <div><b>{x.name}</b><div className="muted">{subCategoryLabel(x.subCategory)}</div></div> },
              { title: '来源机构', width: 150, render: (_v, x) => { const p = promotedBy(x); return <div>{orgName(tplOrg(x, allSchemes))}{p && <div className="muted">{p.type === '推荐' ? '分公司推荐' : '总公司采纳'}</div>}</div>; } },
              { title: '适配场景', dataIndex: 'scene' },
              { title: '源方案效果', width: 230, render: (_v, x) => { const ev = evidenceOf(lc, x); return ev ? `${ev.rating ?? ''}　目标达成率 ${pct(ev.metrics.targetRate)}　${effOf(ev.metrics).label.replace(/（.*$/, '')} ${effOf(ev.metrics).value}` : '—'; } },
              { title: '引用', width: 150, render: (_v, x) => { const v = verification(lc, allSchemes, x); return `${v.uses} 次　${v.state}`; } },
            ]} />
          {tpl && tplSource && <div className="selection-note">已选模板：<b>{tpl.name}</b>（v{tpl.version ?? 1}）。带入：{inheritParts(tplSource, tpl.keepAmounts).keep.map((x) => x.label).join('、')}；
            须重填：{inheritParts(tplSource, tpl.keepAmounts).refill.filter((x) => x.key !== 'amount' || !tpl.keepAmounts).map((x) => x.label).join('、')}，创建后在方案中标为待填。
            {tpl.cautions ? <div>使用注意：{tpl.cautions}</div> : null}
          </div>}
        </>}
        {(mode === 'shared' || mode === 'copy') && <>
          {requestedCopy && !copyFrom && !source && <Alert type="warning" showIcon style={{ marginTop: 12 }}
            title={copyDenied ? '链接指向的方案不能作为来源' : '链接指向的来源方案当前不可用'} description={copyDenied ? COPY_ORIGIN_DENIED : '请选择可见的来源方案，或使用可以办理该方案的账号。'} />}
          <Space wrap size={[12, 4]} style={{ marginTop: 16 }}>
            <Input.Search aria-label="搜索来源方案" placeholder="搜索方案名称、编码或机构" allowClear value={query} onChange={(e) => setQuery(e.target.value)} style={{ width: 360, maxWidth: '100%' }} />
            <span className="muted">可选本机构及下辖的方案，以及总公司下发给本机构执行的方案。</span>
          </Space>
          <Table<Scheme> style={{ marginTop: 8 }} size="small" rowKey="id" pagination={{ pageSize: 5, hideOnSinglePage: true, showLessItems: compact }} dataSource={matches} locale={{ emptyText: '没有符合条件的规则配置型方案' }}
            rowSelection={{ type: 'radio', selectedRowKeys: src ? [src] : [], onChange: (k) => { setSrc(String(k[0])); const s = sources.find((x) => x.id === String(k[0])); form.setFieldsValue({ name: mode === 'copy' ? `${s?.basic.name.slice(0, 36)}（复制）` : form.getFieldValue('name'), cat: [s?.basic.category, s?.basic.subCategory] }); } }}
            columns={compact ? [{
              title: '来源方案',
              render: (_v, s) => <div className="scheme-create-source">
                <b>{s.basic.name}</b>
                <div>{subCategoryLabel(s.basic.subCategory)} · {orgName(s.basic.orgId)}{copyOrigin(user, s) === 'hqIssued' ? ` · ${COPY_ORIGIN_TEXT.hqIssued}` : ''}</div>
                <div>{s.basic.periodStart} 至 {s.basic.periodEnd} · <SchemeStatusTag status={s.status} /></div>
              </div>,
            }] : [
              { title: '方案', render: (_v, s) => <b>{s.basic.name}</b> },
              { title: '分类', render: (_v, s) => subCategoryLabel(s.basic.subCategory) },
              { title: '机构', render: (_v, s) => <Space size={6}>{orgName(s.basic.orgId)}{copyOrigin(user, s) === 'hqIssued' && <Tag color="blue" style={{ marginInlineEnd: 0 }}>{COPY_ORIGIN_TEXT.hqIssued}</Tag>}</Space> },
              { title: '期间', render: (_v, s) => `${s.basic.periodStart} 至 ${s.basic.periodEnd}` },
              { title: '状态', render: (_v, s) => <SchemeStatusTag status={s.status} /> },
            ]} />
          {source && <div className="selection-note">已选来源：<b>{source.basic.name}</b>（v{source.version}）。
            {mode === 'shared' ? '带入的指标及统计期间可按需选用，同期方案关系由经办重新确认。'
              : `复制带入的日期、参数和名单需在提交前核对。${openSourceNotes > 0 ? `同时带入 ${openSourceNotes} 项待明确事项。` : ''}`}
          </div>}
          {source && <Checkbox style={{ marginTop: 8 }} checked={withFiles} onChange={(e) => setWithFiles(e.target.checked)}>带入原方案关联文件</Checkbox>}
        </>}
      </Card>
      <Card size="small" title="方案名称、分类与期间">
        <Form form={form} layout="vertical" onFinish={create}
          initialValues={{ master: sp.get('master') ?? undefined, ...(() => {const m=masters.find(x=>x.id===sp.get('master')); return !copyFrom && m?.periodStart && m.periodEnd ? {periodStart:dayjs(m.periodStart),periodEnd:dayjs(m.periodEnd)} : {};})(), ...(copyFrom ? { name: (copyFrom.basic.name.slice(0, 36) + '（复制）'), cat: [copyFrom.basic.category, copyFrom.basic.subCategory] } : {}), ...(requestedTpl && tplSource ? { cat: [tplSource.basic.category, tplSource.basic.subCategory] } : {}) }}>
          <Form.Item name="master" label="所属主方案" rules={[{ required: true, message: '请选择所属主方案' }]} extra="制定机构与渠道沿用主方案。">
            <Select showSearch optionFilterProp="label" onChange={(id:string)=>{ const m=masters.find(x=>x.id===id); if(m?.periodStart && m.periodEnd && !form.getFieldValue('periodStart') && !form.getFieldValue('periodEnd')) form.setFieldsValue({periodStart:dayjs(m.periodStart),periodEnd:dayjs(m.periodEnd)}); }} placeholder="选择主方案" options={[...masters.map((m) => ({ value: m.id, label: m.code ? `${m.name}（${m.code}）` : m.name })), { value: '__new', label: '新建同名主方案（单一子方案）' }]} />
          </Form.Item>
          {creatingMaster && <div className="scheme-create-fields">
            <Form.Item label="新主方案制定机构">
              <Input readOnly aria-label="新主方案制定机构" value={orgName(newScope.orgId)} />
            </Form.Item>
            <Form.Item label="新主方案渠道">
              {user.channel ? <Input readOnly aria-label="新主方案渠道" value={channelDisplayName(newScope.channel)} />
                : <Select aria-label="新主方案渠道" value={newScope.channel} onChange={ch => { setNewChannel(ch); form.setFieldValue('newchannelConfirmation',undefined); }} options={toOptions(CHANNELS)} />}
            </Form.Item>
          </div>}
          {creatingMaster && <ChannelRoutingFields channel={newScope.channel} namePrefix="new" />}
          {changingScope && <Alert type="warning" showIcon style={{ marginBottom: 16 }}
            title="来源与目标的渠道或机构不同"
            description={`来源为${orgName(source.basic.orgId)} · ${channelDisplayName(source.basic.channel)}，目标为${orgName(destination.orgId)} · ${channelDisplayName(destination.channel)}。创建后请核对预算科目、奖励对象和统计范围。`} />}
          <div className="scheme-create-fields scheme-create-identity">
            <Form.Item name="name" label="方案名称" rules={[{ required: true, whitespace: true, message: '请填写方案名称' }]}><Input placeholder="包含年度与范围，如：2026年1月首爆·荣耀累计奖" maxLength={40} showCount /></Form.Item>
            <Form.Item name="cat" label="方案分类（大类 / 子类）" rules={[{ required: true, message: '请选择分类' }]}><Cascader options={ruleCategories} placeholder="选择" /></Form.Item>
          </div>
          {parent?.periodStart && parent.periodEnd && <Space wrap size={[10, 4]} style={{ marginBottom: 12 }}>
            <span className="muted">主方案期间</span>
            <span>{parent.periodStart} 至 {parent.periodEnd}</span>
            <Button size="small" onClick={() => form.setFieldsValue({
              periodStart: dayjs(parent.periodStart),
              periodEnd: dayjs(parent.periodEnd),
            })}>沿用主方案期间</Button>
          </Space>}
          <div className="scheme-create-fields" onKeyDown={(event) => {
            if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault();
          }}>
            <Form.Item name="periodStart" label="方案开始日期" rules={[{ required: true, message: '请选择开始日期' }]}>
              <DatePicker style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="periodEnd" label="方案结束日期" dependencies={['periodStart']} rules={[
              { required: true, message: '请选择结束日期' },
              ({ getFieldValue }) => ({ validator: (_rule, end?: Dayjs) => {
                const start = getFieldValue('periodStart') as Dayjs | undefined;
                return end && start && end.isBefore(start, 'day')
                  ? Promise.reject(new Error('结束日期不能早于开始日期')) : Promise.resolve();
              } }),
            ]}>
              <DatePicker style={{ width: '100%' }} />
            </Form.Item>
          </div>
          <Space><Button type="primary" htmlType="submit" disabled={mode !== 'blank' && !source}>创建并开始配置</Button><Button onClick={() => nav(-1)}>取消</Button></Space>
        </Form>
      </Card>
    </div>
  );
}
