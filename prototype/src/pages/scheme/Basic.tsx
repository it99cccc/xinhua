/**
 * P03 方案 · 基本信息（D01）
 *   方案概况（必填）：名称、分类、主渠道、制定机构、方案期间、方案备注
 *   方案目标：执行监控与事后评价的对照基准，可由奖励项显式引用；至少一项，或登记“本方案不设方案目标”及原因
 *   方案预算：预算金额、上限与预算科目
 *   按需设置（默认折叠，有内容时自动展开）：承接关系、上级发文与报备 / 关联文件与附件
 * 区块锚点：basic-overview / basic-target / basic-budget / basic-undertake / basic-files（见 utils/labels.ts ISSUE_FOCUS）
 */
import { Alert, App, Button, Card, Cascader, Checkbox, Col, DatePicker, Flex, Form, Input, InputNumber, Modal, Popconfirm, Row, Select, Space, Table, Tag, Tooltip, Typography, Upload } from 'antd';
import { masterObjective } from '@/utils/masterObjective';
import { useState } from 'react';
import type { Scheme, SchemeTarget } from '@/types/scheme';
import { TargetModal, blankTarget } from '@/components/TargetEditor';
import { targetScopeOrgIds } from '@/utils/targetRate';
import { PlusOutlined, DeleteOutlined, EditOutlined, PaperClipOutlined, UploadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useScheme } from './SchemeShell';
import { planChannelLabel } from '@/utils/channelRouting';
import { PageHeader, ParamInput, SectionCard } from '@/components/common';
import { ruleCategories, defaultBudgetSubject, setSchemeCategory, orgName } from '@/mock/library';
import { newId } from '@/components/ConditionBuilder';
import { measureName } from '@/utils/describe';
import { ensureVariant } from '@/utils/fixedRules';
import { budgetSubjectKnown, confirmCopyDate, copyDateKey, copyDatePending, noTargetAllowed, syncSchemeCap } from '@/utils/checks';
import { FILING_STATUS, ISSUE_FOCUS, ORG_BASIS, UNDERTAKE, channelDisplayName, labelOf, toOptions } from '@/utils/labels';
import budgetSubjects from '@/components/finance-subject-options.json';
import CopyScopeNotice from './CopyScopeNotice';
import { scopeChanged } from '@/utils/copyScope';
import { canOperate, orgLevel } from '@/utils/lc';
import { useLC } from '@/store/lifecycle';

const d = (s?: string | null) => (s ? dayjs(s) : null);
const budgetOptions = budgetSubjects.map((subject) => ({
  value: subject.code + ' ' + subject.name,
  label: subject.code + ' ' + subject.name,
  group: subject.level_3,
}));

export default function Basic({ only }: { only?: string[] } = {}) {
  const show = (key: string) => !only || only.includes(key);
  /** 一屏版：概况只留名称、分类、期间；备注收在“更多” */
  const slim = !!only?.includes('slim');
  const { modal } = App.useApp();
  const { user } = useLC();
  const { scheme, master, update, readonly, issues } = useScheme();
  const b = scheme.basic;
  const parentGoal = master && masterObjective(master);
  const mismatch = scheme.status === 'draft' && master && scopeChanged(b, master);
  const restoreAffiliation = () => {
    if (!master || !mismatch || readonly || !canOperate(user, master.orgId, master.channel)) return;
    modal.confirm({
      title: '按主方案更新归属',
      content: `制定机构和主渠道将更新为${orgName(master.orgId)} · ${channelDisplayName(master.channel)}。请按该归属核对预算、适用机构和名单。`,
      okText: '更新归属',
      cancelText: '取消',
      onOk: () => update((draft) => {
        const previous = { orgId: draft.basic.orgId, channel: draft.basic.channel };
        draft.copyScope = { source: draft.copyScope?.source ?? previous, mode: draft.copyScope?.mode };
        draft.basic.orgId = master.orgId;
        draft.basic.channel = master.channel;
        const level = orgLevel(master.orgId);
        draft.basic.initiatorLevel = ['总公司', '分公司', '中支', '支公司'].includes(level)
          ? level as Scheme['basic']['initiatorLevel'] : '分公司';
      }),
    });
  };
  /** 字段的检查状态：按问题 path 前缀匹配 */
  const fieldStatus = (path: string) => {
    if (readonly) return undefined;
    const mine = issues.filter((i) => i.path === path || i.path?.startsWith(path + '.'));
    return mine.some((i) => i.level === 'error') ? 'error' as const : mine.some((i) => i.level === 'warn') ? 'warning' as const : undefined;
  };
  const fieldHelp = (path: string) => issues.find((i) => (i.path === path || i.path?.startsWith(path + '.')) && i.level !== 'info')?.text;
  const splitCount = (b.budgetSplit ?? []).length;
  const [target, setTarget] = useState<SchemeTarget | null>(null);
  const [qualitative, setQualitative] = useState<Scheme['basic']['qualitativeTarget']>();
  const recommendedSubject = defaultBudgetSubject[b.subCategory];
  const visibleBudgetOptions = b.budgetSubject && !budgetSubjectKnown(b.budgetSubject)
    ? [{ value: b.budgetSubject, label: b.budgetSubject + '（原值不在科目表中，请重新选择）', group: '' }, ...budgetOptions]
    : budgetOptions;
  const allowNoTarget = noTargetAllowed(b);
  const setParentDoc = (patch: Partial<NonNullable<Scheme['basic']['parentDoc']>>) => update((x) => { x.basic.parentDoc = { ...(x.basic.parentDoc ?? { title: '' }), ...patch }; });
  const fileChoices = [
    ...(scheme.source?.title ? [{ value: 'source', label: scheme.source.title + (scheme.source.docNo ? `（${scheme.source.docNo}）` : '') }] : []),
    ...(scheme.source?.attachments ?? []).map((a, i) => ({ value: `att-${i}`, label: a.name })),
  ];
  const pickParentDoc = (v: string) => {
    if (!scheme.source) return;
    if (v === 'source') setParentDoc({ title: scheme.source.title, docNo: scheme.source.docNo, issueDate: scheme.source.issueDate ?? null });
    else {
      const i = Number(v.slice(4));
      const name = scheme.source.attachments[i]?.name ?? '';
      setParentDoc({ title: scheme.source.title || name, docNo: scheme.source.docNo, issueDate: scheme.source.issueDate ?? null, attachmentNo: name.match(/附件\s*[0-9一二三四五六七八九十]+(?:-[0-9]+)?/)?.[0] ?? '' });
    }
  };
  /** 只读版本不显示录入提示（extra、占位文字） */
  const hint = (t: string) => (readonly ? undefined : t);
  const valueTag = (key: string, what: string) => copyDatePending(scheme, key) && (
    <Space wrap size={4} style={{ marginTop: 4 }}>
      <Tag color="gold" variant="filled" style={{ marginInlineEnd: 0, whiteSpace: 'normal' }}>{what}由原方案复制带入，待核对</Tag>
      {!readonly && <Button id={key === copyDateKey.budget ? 'budget-copy-confirm' : undefined} size="small" type="link" style={{ padding: 0 }} onClick={() => update((x) => confirmCopyDate(x, key))}>已核对</Button>}
    </Space>
  );
  return (
    <div>
      {!only && <PageHeader title="基本信息" />}
      <Form layout="vertical" disabled={readonly}>
        {show('overview') && <Card id={ISSUE_FOCUS.basicOverview} size="small"  title={slim ? undefined : "方案概况"} style={{ marginBottom: 12 }}>
          {mismatch && <div id="basic-affiliation" tabIndex={-1}>
            <Alert type="error" showIcon style={{ marginBottom: 16 }} title="制定机构或主渠道与所属主方案不一致"
              description={`本草稿为${orgName(b.orgId)} · ${channelDisplayName(b.channel)}，所属主方案为${orgName(master.orgId)} · ${channelDisplayName(master.channel)}。`}
              action={!readonly && canOperate(user, master.orgId, master.channel)
                ? <Button size="small" onClick={restoreAffiliation}>按主方案更新归属</Button> : undefined} />
          </div>}
          <Row gutter={16}>
            <Col xs={24} md={slim ? 9 : 14}><Form.Item label="方案名称" required validateStatus={fieldStatus('basic.name')}><Input aria-label="方案名称" value={b.name} maxLength={40} showCount onChange={(e) => update((x) => { x.basic.name = e.target.value; })} /></Form.Item></Col>
            <Col xs={24} md={slim ? 6 : 10}><Form.Item label="大类 / 子类" required validateStatus={fieldStatus('basic.subCategory')}>
              <Cascader options={ruleCategories.some((cat) => cat.value === b.category) ? ruleCategories : [...ruleCategories, { value: b.category, label: '原分类（待核对）', children: [{ value: b.subCategory, label: b.subCategory }] }]} allowClear={false} value={[b.category, b.subCategory]} onChange={(v) => {
                if (!v?.length) return;
                const sub = String(v[1] ?? '');
                update((x) => {
                  setSchemeCategory(x.basic, v[0] as typeof b.category, sub);
                  if (!noTargetAllowed(x.basic)) x.basic.noTarget = false;
                });
              }} />
            </Form.Item></Col>
            {!slim && <Col xs={24} sm={6}><Form.Item label="主渠道"><Input readOnly aria-label="主渠道" value={planChannelLabel(b)} /></Form.Item></Col>}
            {!slim && <Col xs={24} sm={8}><Form.Item label="制定机构" extra={master && !mismatch ? '制定机构与主渠道随所属主方案带入。' : undefined}><Input readOnly aria-label="制定机构" value={orgName(b.orgId)} /></Form.Item></Col>}
            <Col xs={24} sm={slim ? 24 : 10} md={slim ? 9 : undefined}><Form.Item label="方案期间" required validateStatus={fieldStatus('basic.period')}>
              <DatePicker.RangePicker style={{ width: '100%' }} value={[d(b.periodStart), d(b.periodEnd)]} onChange={(r) => update((x) => { x.basic.periodStart = r?.[0]?.format('YYYY-MM-DD') ?? null; x.basic.periodEnd = r?.[1]?.format('YYYY-MM-DD') ?? null; })} />
            </Form.Item></Col>
            {!slim && <Col span={24}><Form.Item label="方案备注" style={{ marginBottom: 0 }}>
              <Input.TextArea autoSize={{ minRows: 1, maxRows: 4 }} value={b.note} placeholder={hint('选填：口径补充、政策出处、审批意见等')} onChange={(e) => update((x) => { x.basic.note = e.target.value; })} />
            </Form.Item></Col>}
          </Row>
        </Card>}

        {show('target') && <Card id={ISSUE_FOCUS.basicTarget} size="small" title="方案目标" style={{ marginBottom: 12 }}
          extra={<Space>{valueTag(copyDateKey.targets, '方案目标')}</Space>}>
          {(parentGoal || b.parentObjective) && <div style={{ marginBottom: 8 }}>
            <Checkbox checked={!!b.parentObjective} disabled={readonly} onChange={({ target }) => update(x => {
              if (target.checked && parentGoal) {
                x.basic.parentObjective = parentGoal;
                x.basic.noTarget = false;
                delete x.basic.noTargetReason;
              } else delete x.basic.parentObjective;
            })}>承接主方案整体目标</Checkbox>
            <Typography.Text type="secondary">{(b.parentObjective ?? parentGoal)?.lines.join('；')}</Typography.Text>
          </div>}
          {(!b.noTarget && (b.targets.length > 0 || !b.qualitativeTarget && !b.parentObjective)) && <Table size="small" rowKey="id" pagination={false} dataSource={b.targets} locale={{ emptyText: '未设置方案目标' }} columns={[
            { title: '目标名称', width: 160, render: (_v, t) => <><b>{t.label}</b>{t.basisNote && <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12 }}>目标来源：{t.basisNote}</Typography.Text>}</> },
            { title: '衡量指标', render: (_v, t) => { const m = scheme.measures.find((x) => x.id === t.measureId); return m ? <span style={{ fontSize: 12.5 }}>{measureName(m, scheme.measures)}</span> : <Typography.Text type="warning" style={{ fontSize: 12.5 }}>未选择指标</Typography.Text>; } },
            { title: '目标值', width: 300, render: (_v, t, i) => <ParamInput value={t.value} unit={t.unit} orgIds={targetScopeOrgIds(scheme)} onChange={(v) => update((x) => { x.basic.targets[i].value = v; })} /> },
            ...(readonly ? [] : [{ title: '操作', width: 110, render: (_v: unknown, t: SchemeTarget) => (
              <Space size={0}>
                <Button size="small" type="link" icon={<EditOutlined />} onClick={() => setTarget(t)}>编辑</Button>
                <Popconfirm title="确认删除该目标？" onConfirm={() => update((x) => { x.basic.targets = x.basic.targets.filter((y) => y.id !== t.id); })}><Button size="small" type="text" danger icon={<DeleteOutlined />} /></Popconfirm>
              </Space>
            ) }]),
          ]} />}
          {b.qualitativeTarget && <div style={{ padding: '6px 0', overflowWrap: 'anywhere' }}>
            <Flex gap={8} align="center" wrap>
              <Typography.Text strong>定性目标</Typography.Text>
              {!readonly && <>
                <Button size="small" type="link" onClick={() => setQualitative(b.qualitativeTarget)}>编辑定性目标</Button>
                <Popconfirm title="确认删除定性目标？" onConfirm={() => update((x) => { delete x.basic.qualitativeTarget; })}>
                  <Button size="small" type="text" danger>删除定性目标</Button>
                </Popconfirm>
              </>}
            </Flex>
            <Typography.Paragraph style={{ margin: '4px 0' }}>{b.qualitativeTarget.objective}</Typography.Paragraph>
            <Typography.Text type="secondary">评价依据　{b.qualitativeTarget.evidence || '待补充'}</Typography.Text>
          </div>}
          <Flex gap={12} align="center" wrap style={{ marginTop: 6 }}>
            {!readonly && !b.noTarget && <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => setTarget(blankTarget(newId('t')))}>添加量化目标</Button>}
            {!readonly && !b.noTarget && !b.qualitativeTarget && <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => setQualitative({ objective: '', evidence: '' })}>添加定性目标</Button>}
            {!b.targets.length && !b.qualitativeTarget && !b.parentObjective && (
              <Tooltip title={allowNoTarget ? '' : '仅基础管理类、客户活动类方案可选'}>
                <Checkbox disabled={readonly || !allowNoTarget} checked={!!b.noTarget} onChange={(e) => update((x) => { x.basic.noTarget = e.target.checked; })}>本方案不设方案目标</Checkbox>
              </Tooltip>
            )}
          </Flex>
          {b.noTarget && <Form.Item label="不设方案目标的原因" required validateStatus={fieldStatus('basic.targets')} style={{ marginTop: 8, marginBottom: 0 }}>
            <Input value={b.noTargetReason} placeholder={hint('请填写原因')} onChange={(e) => update((x) => { x.basic.noTargetReason = e.target.value; })} />
          </Form.Item>}
          {!b.noTarget && fieldStatus('basic.targets') === 'error' && <Typography.Text type="danger" style={{ display: 'block', marginTop: 6, fontSize: 12.5 }}>{fieldHelp('basic.targets')}</Typography.Text>}
          <TargetModal open={!!target} value={target} scheme={scheme} onClose={() => setTarget(null)}
            onSave={(t, period, periodAgg) => {
              update((x) => {
                const next = { ...t, measureId: ensureVariant(x, t.measureId, { scopeId: 'self', period, periodAgg }) };
                const i = x.basic.targets.findIndex((y) => y.id === t.id);
                if (i >= 0) x.basic.targets[i] = next; else x.basic.targets.push(next);
                for (const reward of x.rewards) {
                  for (const control of reward.controls) {
                    if (control.type === 'coefficient' && control.targetId === t.id)
                      control.keyRef = {kind:'measure', measureId:next.measureId};
                  }
                  for (const draft of Object.values(x.rewardCoefficientDrafts?.[reward.id] ?? {})) {
                    if (draft.mode === 'table' && draft.targetId === t.id)
                      draft.keyRef = {kind:'measure', measureId:next.measureId};
                  }
                }
                x.basic.noTarget = false;
              });
              setTarget(null);
            }} />
          {qualitative && <Modal title={b.qualitativeTarget ? '编辑定性目标' : '添加定性目标'} open okText="保存" cancelText="取消"
            okButtonProps={{ disabled: !qualitative.objective.trim() }}
            onCancel={() => setQualitative(undefined)}
            onOk={() => {
              update((x) => {
                x.basic.qualitativeTarget = { objective: qualitative.objective.trim(), evidence: qualitative.evidence.trim() };
                x.basic.noTarget = false;
              });
              setQualitative(undefined);
            }}>
            <Form.Item label="定性目标" required>
              <Input.TextArea aria-label="定性目标" rows={2} maxLength={300} value={qualitative.objective}
                onChange={(e) => setQualitative({ ...qualitative, objective: e.target.value })} />
            </Form.Item>
            <Form.Item label="评价依据（提交前补齐）" style={{ marginBottom: 0 }}>
              <Input.TextArea aria-label="评价依据" rows={2} maxLength={300} value={qualitative.evidence}
                onChange={(e) => setQualitative({ ...qualitative, evidence: e.target.value })} />
            </Form.Item>
          </Modal>}
        </Card>}

        {show('budget') && <Card id={ISSUE_FOCUS.basicBudget} size="small" title="方案预算" style={{ marginBottom: 12 }}>
          <CopyScopeNotice part="budget" />
          <Row gutter={16}>
            <Col xs={24} md={12}>{b.sharedBudget ? <Form.Item label="共享预算" extra="立项时按本次申报额占用，各成员合计受共享额度控制。">
              {b.sharedBudget.name} · {b.sharedBudget.amount.toLocaleString()} 元
            </Form.Item> : <Form.Item label="预算金额（元）" required={!b.budgetUnlimited} validateStatus={fieldStatus('basic.budgetAmount')} help={fieldStatus('basic.budgetAmount') ? fieldHelp('basic.budgetAmount') : undefined}
              extra={hint(b.budgetUnlimited && !scheme.change
                ? '应发总额不设预算上限。提交立项时仍需填写申报预算。'
                : '提交立项即预占，审批通过后转为占用')}>
              <InputNumber<string> id="budget-amount-input" aria-label="预算金额" style={{ width: '100%' }} disabled={readonly || b.budgetUnlimited} value={b.budgetUnlimited || b.budgetAmount == null ? null : String(b.budgetAmount)} min="0" suffix="元"
                formatter={(v, info) => info.userTyping ? info.input : v == null || v === '' ? '' : Number(v).toLocaleString()}
                parser={(v) => (v ?? '').replace(/,/g, '')} onChange={(v) => update((x) => { x.basic.budgetAmount = v == null || v === '' ? null : Number(v); syncSchemeCap(x); })} />
              <div>{valueTag(copyDateKey.budget, '预算金额')}</div>
              <Checkbox style={{ marginTop: 6 }} checked={!!b.budgetUnlimited} onChange={(e) => update((x) => {
                x.basic.budgetUnlimited = e.target.checked;
                if (e.target.checked) {
                  x.basic.savedBudgetAmount = x.basic.budgetAmount;
                  x.basic.budgetAmount = 0;
                } else {
                  x.basic.budgetAmount = x.basic.savedBudgetAmount ?? (x.basic.budgetAmount || null);
                  delete x.basic.savedBudgetAmount;
                }
                syncSchemeCap(x);
              })}>不设预算上限</Checkbox>
              {b.budgetUnlimited && <Input id="budget-unlimited-reason" aria-label="不设预算上限的原因" style={{ marginTop: 6 }} placeholder={hint('请填写不设预算上限的原因')} value={b.budgetUnlimitedReason} status={b.budgetUnlimitedReason?.trim() ? undefined : 'error'}
                onChange={(e) => update((x) => { x.basic.budgetUnlimitedReason = e.target.value; })} />}
            </Form.Item>}</Col>
            <Col xs={24} md={12}><Form.Item label="预算科目" validateStatus={fieldStatus('basic.budgetSubject')}>
              <Select id="budget-subject-input" aria-label="预算科目" showSearch optionFilterProp="label" value={b.budgetSubject ?? undefined} placeholder={hint('搜索科目代码或名称')}
                onSelect={(value: string) => update((x) => {
                  x.basic.budgetSubject = value;
                  delete x.basic.budgetSubjectFollowsCategory;
                })} options={visibleBudgetOptions} />
              {!readonly && recommendedSubject && recommendedSubject !== b.budgetSubject && (
                <Flex gap={6} align="center" wrap style={{ marginTop: 4 }}>
                  <Typography.Text type="secondary">分类推荐　{recommendedSubject}</Typography.Text>
                  <Button size="small" type="link" onClick={() => update((x) => {
                    const recommended = defaultBudgetSubject[x.basic.subCategory];
                    if (recommended) {
                      x.basic.budgetSubject = recommended;
                      x.basic.budgetSubjectFollowsCategory = true;
                    }
                  })}>采用推荐科目</Button>
                </Flex>
              )}
            </Form.Item></Col>
          </Row>
        </Card>}

        {only?.includes('note') && <Card size="small" title="方案备注" style={{ marginBottom: 12 }}>
          <Input.TextArea aria-label="方案备注" autoSize={{ minRows: 1, maxRows: 4 }} value={b.note} placeholder={hint('选填：口径补充、政策出处、审批意见等')} onChange={(e) => update((x) => { x.basic.note = e.target.value; })} />
        </Card>}
        {show('undertake') && <SectionCard id={ISSUE_FOCUS.basicUndertake} title="承接关系、上级发文与报备" question="默认：直接推动型、最新架构、不拆分出资" defaultOpen={b.undertake === '02' || splitCount > 0 || !!b.filing?.status}
          status={fieldStatus('basic.parentDoc') === 'error' ? 'error' : undefined}
          summary={`${labelOf(UNDERTAKE, b.undertake)}；${labelOf(ORG_BASIS, b.orgBasis)}；${splitCount ? `出资拆分 ${splitCount} 方` : '不拆分出资'}${b.filing?.status ? `；${b.filing.status}` : ''}`}>
          <Row gutter={16}>
            <Col span={6}><Form.Item label="承接关系" extra={hint('承接上级方案时选总分联动型，并填写上级发文')}><Select value={b.undertake} onChange={(v) => update((x) => { x.basic.undertake = v; })} options={toOptions(UNDERTAKE)} /></Form.Item></Col>
            <Col span={6}><Form.Item label="组织归属口径" extra={hint('组织架构调整期间的归集口径')}><Select value={b.orgBasis} onChange={(v) => update((x) => { x.basic.orgBasis = v; })} options={toOptions(ORG_BASIS)} /></Form.Item></Col>
            <Col span={12}><Form.Item label="出资拆分">
              <Space orientation="vertical" style={{ width: '100%' }}>
                {(b.budgetSplit ?? []).map((s, i) => <Space.Compact key={i}><Input style={{ width: 90 }} value={s.source} disabled /><InputNumber style={{ width: 170 }} value={s.amount} placeholder={hint('金额')} suffix="元" onChange={(v) => update((x) => { x.basic.budgetSplit![i].amount = v; })} /></Space.Compact>)}
                {!readonly && <Button size="small" type="dashed" onClick={() => update((x) => { x.basic.budgetSplit = [...(x.basic.budgetSplit ?? []), { source: x.basic.budgetSplit?.length ? '分公司' : '总公司', amount: null }]; })}>添加出资方</Button>}
              </Space>
            </Form.Item></Col>
            {b.undertake === '02' && <>
              <Col span={24}>
                <Typography.Text strong>上级发文</Typography.Text>
                {!readonly && fileChoices.length > 0 && <Select size="small" style={{ width: 360, marginLeft: 12 }} placeholder={hint('从关联文件中选取')} value={null} options={fileChoices} onChange={pickParentDoc} />}
              </Col>
              <Col span={10}><Form.Item label="发文名称" required validateStatus={!b.parentDoc?.title?.trim() ? fieldStatus('basic.parentDoc') : undefined} style={{ marginTop: 8 }}>
                <Input value={b.parentDoc?.title} placeholder={hint('如：关于印发《……》的通知')} onChange={(e) => setParentDoc({ title: e.target.value })} />
              </Form.Item></Col>
              <Col span={5}><Form.Item label="文号" required validateStatus={!b.parentDoc?.docNo?.trim() ? fieldStatus('basic.parentDoc') : undefined} style={{ marginTop: 8 }}>
                <Input value={b.parentDoc?.docNo} placeholder={hint('如：新华营发〔2026〕12 号')} onChange={(e) => setParentDoc({ docNo: e.target.value })} />
              </Form.Item></Col>
              <Col span={4}><Form.Item label="发文日期" style={{ marginTop: 8 }}><DatePicker style={{ width: '100%' }} value={d(b.parentDoc?.issueDate)} onChange={(v) => setParentDoc({ issueDate: v?.format('YYYY-MM-DD') ?? null })} /></Form.Item></Col>
              <Col span={5}><Form.Item label="附件序号" style={{ marginTop: 8 }}><Input value={b.parentDoc?.attachmentNo} placeholder={hint('如：附件1-3')} onChange={(e) => setParentDoc({ attachmentNo: e.target.value })} /></Form.Item></Col>
              <Col span={6}><Form.Item label="本地转化政策编号"><Input value={b.parentDoc?.localPolicyNo} onChange={(e) => setParentDoc({ localPolicyNo: e.target.value })} /></Form.Item></Col>
            </>}
            <Col span={6}><Form.Item label="报备状态">
              <Select allowClear value={b.filing?.status ?? undefined} placeholder={readonly ? '未填写' : '选择'} options={toOptions(FILING_STATUS)}
                onChange={(v) => update((x) => { x.basic.filing = { status: v ?? null, date: v === '已报备' ? x.basic.filing?.date ?? null : null }; })} />
            </Form.Item></Col>
            {b.filing?.status === '已报备' && <Col span={6}><Form.Item label="报备日期" validateStatus={fieldStatus('basic.filing')}>
              <DatePicker style={{ width: '100%' }} value={d(b.filing.date)} onChange={(v) => update((x) => { x.basic.filing = { status: '已报备', date: v?.format('YYYY-MM-DD') ?? null }; })} />
            </Form.Item></Col>}
          </Row>
        </SectionCard>}

        {show('files') && <SectionCard id={ISSUE_FOCUS.basicFiles} title="关联文件与附件" question="（选填）" defaultOpen={!!scheme.source?.title}
          summary={scheme.source?.title || '未关联；方案以系统内配置为准，需要对外发文时可由“检查与提交 · 方案说明”导出'}>
          <Row gutter={16}>
            <Col span={12}><Form.Item label="文件标题"><Input value={scheme.source?.title} placeholder={hint('如：关于下发2026年1月首爆营销企划案的通知')} onChange={(e) => update((x) => { x.source = { ...(x.source ?? { attachments: [] }), title: e.target.value }; })} /></Form.Item></Col>
            <Col span={6}><Form.Item label="文号"><Input value={scheme.source?.docNo} onChange={(e) => update((x) => { x.source = { ...(x.source ?? { title: '', attachments: [] }), docNo: e.target.value }; })} /></Form.Item></Col>
            <Col span={6}><Form.Item label="日期"><DatePicker style={{ width: '100%' }} value={d(scheme.source?.issueDate)} onChange={(v) => update((x) => { x.source = { ...(x.source ?? { title: '', attachments: [] }), issueDate: v?.format('YYYY-MM-DD') }; })} /></Form.Item></Col>
            <Col span={24}><Form.Item label="附件" style={{ marginBottom: 0 }}>
              <Space wrap>
                {(scheme.source?.attachments ?? []).map((a) => <Tag key={a.name} icon={<PaperClipOutlined />} closable={!readonly}
                  onClose={() => update((x) => { if (x.source) x.source.attachments = x.source.attachments.filter((item) => item.name !== a.name); })}>{a.name}</Tag>)}
                {!scheme.source?.attachments.length && <Typography.Text type="secondary">未登记附件</Typography.Text>}
                {!readonly && <Upload multiple showUploadList={false} beforeUpload={(file) => {
                  update((x) => {
                    if (!x.source) x.source = { title: '', attachments: [] };
                    if (!x.source.attachments.some((item) => item.name === file.name)) x.source.attachments.push({ name: file.name });
                  });
                  return Upload.LIST_IGNORE;
                }}><Button size="small" icon={<UploadOutlined />}>登记附件</Button></Upload>}
              </Space>
            </Form.Item></Col>
          </Row>
        </SectionCard>}
      </Form>
    </div>
  );
}
