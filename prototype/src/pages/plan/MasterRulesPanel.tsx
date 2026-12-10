/**
 * 主方案 · 通用规则
 * 对全部子方案统一生效的规则在这里设置一次，子方案自动继承、不重复配置：
 *   对象与范围  人员/机构筛选、参加门槛、业绩认定、保单范围
 *   兑现与控制  兑现方式、计税方式、兑现凭证、退出追回与补还、解释与修订
 *   子方案之间  不可兼得 / 择高享受、主方案总额上限
 * 每条规则两档强度：统一执行（子方案不可改）/ 默认沿用（子方案可调整，须填写原因，审批时单独列出）。
 * 规则不设适用范围：只对人员有意义的规则，遇奖励对象为机构的子方案由系统判为不适用。
 * 保存后草稿子方案立即同步；已提交的子方案停在原规则版本，通过方案变更生效。
 */
import { ThresholdShortcuts } from '@/components/ThresholdShortcuts';
import { IndicatorBuilder, IndicatorPickModal, type BuilderSeed, type Picked } from '@/components/IndicatorKit';
import { referBase, referCommon, referIndicator } from '@/utils/indicatorLib';
import { boot } from '@/store/boot';
import { groupConditionProblems } from '@/utils/checks';
import { policyDateProblems } from '@/utils/policyDates';
import { useMemo, useState, type ReactNode } from 'react';
import { Alert, App, Button, Card, Checkbox, ConfigProvider, Drawer, Flex, Input, InputNumber, Radio, Segmented, Select, Space, Table, Tag, Typography } from 'antd';
import { DeleteOutlined, LockOutlined, PlusOutlined, SettingOutlined } from '@ant-design/icons';
import { useAct } from '@/store/lifecycle';
import { Section } from '@/components/lc';
import { ConditionBuilder, ConditionList, newId } from '@/components/ConditionBuilder';
import { TimeRuleForm } from '@/components/FixedAreas';
import { usePolicyRules } from '@/components/PolicyRules';
import { activeDimensions } from '@/mock/library';
import { isGroup } from '@/types/scheme';
import type { Condition, ConditionGroup, Scheme } from '@/types/scheme';
import type { Master, MasterRules, RuleStrength, Runtime } from '@/types/lifecycle';
import { conditionValueProblem } from '@/utils/conditions';
import {
  PRODUCT_COMMON_IDS, PRODUCT_DIM_IDS, objectFilters, objectThresholds, policyText,
  setObjectConditions, setProductScope,
} from '@/utils/fixedRules';
import { CLAWBACK_ACTIONS, CLAWBACK_TRIGGERS, EVIDENCE_OPTIONS, OVERFLOW_OPTIONS, PAY_CHANNELS, SETTLE_METHODS, TAX_MODES } from '@/utils/labels';
import { wan, yuan } from '@/utils/lc';
import {
  GROUP_NAME, RELATION_NAME, SECTION_NAME, STRENGTH_NAME, capText, emptyRules, hasMasterRules, masterCapUsage, masterRuleList, rulesChanged,
  saveMasterRules, staleMasterRules, tidyRules, type MasterRule, type RuleSection,
} from '@/utils/masterRules';

type Kid = { rt: Runtime; s: Scheme };
type Relation = MasterRules['relations'][number];

const cDim = (c: Condition) => (c.field.kind === 'dimension' ? c.field.dimensionId : '');
const dimName = (id: string) => activeDimensions.find((d) => d.id === id)?.name ?? id;
const dimCond = (id: string): Condition => {
  const d = activeDimensions.find((y) => y.id === id);
  return { id: newId('c'), field: { kind: 'dimension', dimensionId: id }, op: d?.operators.includes('in') ? 'in' : d?.operators[0] ?? 'in' };
};
const FILTER_DIMS = activeDimensions.filter((d) => d.id !== 'D05-27' && (d.group === '人员' || d.group === '组织'));
const COMMON_FILTERS = ['D05-08', 'D05-04', 'D05-09', 'D05-15'];

export const StrengthTag = ({ strength }: { strength: RuleStrength }) => (
  <Tag variant="filled" color={strength === 'lock' ? 'blue' : 'gold'} style={{ marginInlineEnd: 0 }}>
    {strength === 'lock' && <LockOutlined style={{ marginRight: 4 }} />}{STRENGTH_NAME[strength]}
  </Tag>
);

const audienceText = (rule: Pick<MasterRule, 'audience'>) => (rule.audience === 'person' ? '仅人员对象' : rule.audience === 'org' ? '仅机构对象' : '');

/** 规则清单（只读）：主方案页与编辑窗口顶部共用 */
function scopeSummary(rule: MasterRule, kids: Kid[]) {
  const drafts = kids.filter(k => k.rt.kind === 'rule' && k.s.status === 'draft');
  if (!rule.audience || !drafts.length) return audienceText(rule) || '全部子方案';
  const skipped = drafts.filter(k => k.s.participants.objectType !== rule.audience);
  return [audienceText(rule), `适用 ${drafts.length - skipped.length}/${drafts.length} 个草稿`,
    skipped.length ? `不适用：${skipped.map(k => k.s.basic.name || '未命名').join('、')}` : ''].filter(Boolean).join(' · ');
}
function RuleTable({ rules, kids }: { rules: MasterRule[]; kids: Kid[] }) {
  return (
    <Table size="small" rowKey="key" pagination={false} dataSource={rules} locale={{ emptyText: '尚未设置' }}
      columns={[
        { title: '规则', width: 150, render: (_v, r) => <span>{SECTION_NAME[r.section]}</span>, onCell: (r, i) => ({ rowSpan: i != null && rules[i - 1]?.section === r.section ? 0 : rules.filter((x) => x.section === r.section).length }) },
        { title: '内容', render: (_v, r) => <span>{r.name !== SECTION_NAME[r.section] && <b style={{ fontWeight: 500, marginRight: 8 }}>{r.name}</b>}{r.text}</span> },
        { title: '适用对象', width: 220, render: (_v, r) => scopeSummary(r, kids) },
        { title: '强度', width: 110, render: (_v, r) => <StrengthTag strength={r.strength} /> },
      ]} />
  );
}

export default function MasterRulesPanel({ master: m, kids, mine }: { master: Master; kids: Kid[]; mine: boolean }) {
  const act = useAct();
  const { message } = App.useApp();
  const [draft, setDraft] = useState<MasterRules | null>(null);
  const rules = useMemo(() => masterRuleList(m.rules), [m.rules]);
  const ruleKids = kids.filter((k) => k.rt.kind === 'rule');
  const draftKids = ruleKids.filter((k) => k.s.status === 'draft');
  const fixedKids = ruleKids.filter((k) => k.s.status !== 'draft');
  const staleKids = fixedKids.filter((k) => staleMasterRules(k.s, m));
  const usage = masterCapUsage(m, kids.map((k) => k.s));
  const nameOf = (id: string) => kids.find((k) => k.s.id === id)?.s.basic.name || '（未命名）';
  const has = hasMasterRules(m);

  const open = () => setDraft(structuredClone(m.rules ?? emptyRules(m)));
  const edit = (fn: (r: MasterRules) => void) => setDraft((d) => { if (!d) return d; const next = structuredClone(d); fn(next); return next; });
  const editCarrier = (fn: (s: Scheme) => void) => edit((r) => fn(r.carrier));

  return (
    <Section title="通用规则" extra={mine && <Button size="small" icon={<SettingOutlined />} onClick={open}>{has ? '维护通用规则' : '设置通用规则'}</Button>}>
      {!has
        ? <Typography.Text type="secondary">尚未设置。对全部子方案统一生效的规则（如参加门槛、业绩认定、追回规定、解释权）在这里设置一次，子方案自动继承，不必逐个填写。</Typography.Text>
        : <>
          {m.rules?.defaults?.crossPolicy && <div>未登记同期关系时默认可兼得，已指定的同期限领关系优先。</div>}
          {m.rules?.defaults?.overflow && <div>子方案预算超出时默认按{OVERFLOW_OPTIONS.find(o => o.value === m.rules?.defaults?.overflow)?.label}处理。</div>}
          {rules.length > 0 && <RuleTable rules={rules} kids={kids} />}
          {(m.rules!.relations.length > 0 || !!capText(m.rules)) && <div style={{ marginTop: rules.length ? 10 : 0 }}>
            {m.rules!.relations.map((r) => (
              <div key={r.id} style={{ padding: '3px 0' }}>
                <Tag variant="filled" style={{ marginInlineEnd: 8 }}>子方案之间</Tag>
                「{nameOf(r.a)}」与「{nameOf(r.b)}」{RELATION_NAME[r.relation]}{r.note ? `（${r.note}）` : ''}
              </div>
            ))}
            {!!capText(m.rules) && <div style={{ padding: '3px 0' }}>
              <Tag variant="filled" style={{ marginInlineEnd: 8 }}>总额上限</Tag>{capText(m.rules)}
              {usage && <Typography.Text type={usage.over ? 'danger' : 'secondary'} style={{ marginLeft: 8 }}>
                子方案预算合计 {wan(usage.total)}{usage.over ? `，超出 ${wan(usage.total - usage.cap)}` : ''}
              </Typography.Text>}
            </div>}
          </div>}
          <div className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>
            规则第 {m.rules!.version} 版{m.rules!.updatedBy ? `　${m.rules!.updatedBy}　${m.rules!.updatedAt ?? ''}` : ''}
            {ruleKids.length > 0 && `　｜　草稿子方案 ${draftKids.length} 个随规则同步`}
            {fixedKids.length > 0 && `，已提交的 ${fixedKids.length} 个按提交时的版本执行`}
            {staleKids.length > 0 && <Typography.Text type="warning" style={{ fontSize: 12.5 }}>（其中 {staleKids.length} 个早于现行版本，须通过方案变更生效：{staleKids.map((k) => k.s.basic.name).join('、')}）</Typography.Text>}
          </div>
        </>}

      {draft && <RulesDrawer master={m} kids={kids} draft={draft} edit={edit} editCarrier={editCarrier}
        draftCount={draftKids.length} fixedCount={fixedKids.length}
        onClose={() => setDraft(null)}
        onSave={() => {
          const done = act((c) => saveMasterRules(c, m.id, draft));
          if (done === undefined) return;
          message.success(done ? `通用规则已保存${draftKids.length ? `，${draftKids.length} 个草稿子方案已同步` : ''}` : '规则内容没有变化');
          setDraft(null);
        }} />}
    </Section>
  );
}

function Block({ title, hint, extra, children }: { title: string; hint?: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <Card size="small" style={{ marginBottom: 12 }} extra={extra}
      title={<span>{title}{hint && <Typography.Text type="secondary" style={{ fontWeight: 400, fontSize: 12.5, marginLeft: 8 }}>{hint}</Typography.Text>}</span>}>
      {children}
    </Card>
  );
}

function RulesDrawer({ master: m, kids, draft, edit, editCarrier, onClose, onSave, draftCount, fixedCount }: {
  master: Master; kids: Kid[]; draft: MasterRules;
  edit: (fn: (r: MasterRules) => void) => void; editCarrier: (fn: (s: Scheme) => void) => void;
  onClose: () => void; onSave: () => void; draftCount: number; fixedCount: number;
}) {
  const { modal, message } = App.useApp();
  const carrier = draft.carrier;
  const [picker, setPicker] = useState<{ apply: (id: string) => void; search?: string } | null>(null);
  const [builder, setBuilder] = useState<{ seed?: BuilderSeed } | null>(null);
  const pickMeasure = (apply: (id: string) => void, search?: string) => setPicker({ apply, search });
  const applyPick = (picked: Picked) => {
    if (!picker) return;
    const next = structuredClone(carrier);
    try {
      const id = picked.kind === 'custom' ? referIndicator(next, picked.ci, boot().lc.indicators)
        : picked.kind === 'common' ? referCommon(next, picked.id) : referBase(next, picked.indicatorId);
      if (!id) { message.error('未找到所选指标'); return; }
      edit(rules => { rules.carrier = next; });
      picker.apply(id);
      setBuilder(null);
      setPicker(null);
    } catch (error) {
      message.error(error instanceof Error ? error.message : '指标引用失败');
    }
  };
  const st = carrier.settlement;
  const list = masterRuleList(draft);
  const filters = objectFilters(carrier);
  const thresholds = objectThresholds(carrier);
  const product = carrier.productScope ?? [];
  const productUsed = new Set(product.map(cDim));
  const policyRules = usePolicyRules(product, (v) => editCarrier((x) => setProductScope(x, v)));
  const [policyOpen, setPolicyOpen] = useState(false);
  const ruleKids = kids.filter((k) => k.rt.kind === 'rule' && !['terminated', 'archived'].includes(k.s.status));
  const kidOptions = ruleKids.map((k) => ({ value: k.s.id, label: k.s.basic.name || '（未命名）' }));
  const thresholdDims = (() => { const ids: string[] = activeDimensions.filter(d => d.group === '人员').map(d => d.id); const walk = (it: Condition | ConditionGroup) => { if (isGroup(it)) it.items.forEach(walk); else if (it.field.kind === 'dimension') ids.push(it.field.dimensionId); }; thresholds.forEach(walk); return [...new Set(ids)]; })();

  const strengthOf = (key: string): RuleStrength => list.find(r => r.key === key)?.strength ?? 'lock';
  const setStrength = (key: string, v: RuleStrength) => edit((r) => {
    if (key === 'method' && r.carrier.settlement.channels.length && !r.strength.channels) {
      r.strength.channels = r.strength.method ?? 'lock';
    }
    if (v === 'default' || key === 'channels') r.strength[key] = v; else delete r.strength[key];
  });
  const Strength = ({ ruleKey }: { ruleKey: string }) => (
    <Segmented size="small" value={strengthOf(ruleKey)} onChange={(v) => setStrength(ruleKey, v as RuleStrength)}
      options={[{ value: 'lock', label: STRENGTH_NAME.lock }, { value: 'default', label: STRENGTH_NAME.default }]} />
  );
  /** 一个规则分区下各条规则的强度 */
  const strengthRows = (section: RuleSection) => {
    const rows = list.filter((r) => r.section === section);
    if (!rows.length) return null;
    return (
      <div className="master-strength">
        {rows.map((r) => (
          <Flex key={r.key} gap={8} align="center" justify="space-between" className="master-strength-row">
            <span className="text">{[r.name !== SECTION_NAME[r.section] ? r.name : '', r.text].filter(Boolean).join(' ') || '（待填写）'}
              {audienceText(r) && <Typography.Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>{scopeSummary(r, kids)}</Typography.Text>}</span>
            <Strength ruleKey={r.key} />
          </Flex>
        ))}
      </div>
    );
  };

  const problems: string[] = [
    ...policyDateProblems(carrier.policy, {start:m.periodStart, end:m.periodEnd}),
    ...[...filters, ...product].filter((c) => conditionValueProblem(c)).map((c) => `「${dimName(cDim(c))}」${conditionValueProblem(c)}`),
    ...groupConditionProblems({ id: 'master-thresholds', logic: 'and', items: thresholds }, { measures: carrier.measures }),
    ...(draft.relations.some((r) => !r.a || !r.b) ? ['子方案之间的关系需选定两个子方案'] : []),
    ...(draft.relations.some((r) => r.a && r.a === r.b) ? ['子方案之间的关系不能选同一个子方案'] : []),
    ...(st.clawbacks.some((c) => !c.trigger || !c.action) ? ['退出、追回与补还有未选的触发情形或处理方式'] : []),
    ...(draft.cap?.amount && !draft.cap.overflow ? ['已填写主方案总额上限，请选择超出时的处理方式'] : []),
  ];
  const changed = rulesChanged(m.rules, tidyRules(structuredClone(draft), kids.map((k) => k.s.id)));
  const close = () => {
    if (!changed) { onClose(); return; }
    modal.confirm({ title: '放弃未保存的修改', content: '通用规则的修改尚未保存。', okText: '放弃修改', cancelText: '继续编辑', onOk: onClose });
  };

  return (
    <Drawer open size={920} destroyOnHidden title={`通用规则 · ${m.name}`} onClose={close} className="master-rules-drawer"
      footer={<Flex justify="space-between" align="center" gap={12}>
        <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
          保存后：{draftCount ? `${draftCount} 个草稿子方案立即按新规则同步` : '新建的子方案自动继承'}
          {fixedCount ? `；已提交的 ${fixedCount} 个子方案不受影响，须通过方案变更生效` : ''}。
        </Typography.Text>
        <Space>
          <Button onClick={close}>取消</Button>
          <Button type="primary" disabled={!changed || problems.length > 0} onClick={onSave}>保存</Button>
        </Space>
      </Flex>}>
      <Alert type="info" showIcon style={{ marginBottom: 12 }}
        title="这里的规则对本主方案下全部子方案生效，子方案不再重复配置"
        description="统一执行：子方案不可修改。默认沿用：子方案可以调整，须填写原因，审批时单独列出。只对人员有意义的规则，奖励对象为机构的子方案自动不适用。指标口径（如回访成功、犹豫期、折算）仍在指标中定义。" />
      {problems.length > 0 && <Alert type="warning" showIcon style={{ marginBottom: 12 }} title="保存前请处理" description={problems.join('；')} />}

      <div className="block-title"><b>{GROUP_NAME.scope}</b><span>谁能参加、哪些业绩算数</span></div>
      <Block title="人员 / 机构筛选" hint="限定参与对象的属性">
        <ConditionList value={filters} scope={{ dimensionIds: [...new Set([...FILTER_DIMS.map((d) => d.id), ...filters.map(cDim)])] }} hideAdd emptyText=""
          onChange={(next) => editCarrier((x) => setObjectConditions(x, next, objectThresholds(x)))} />
        <Flex gap={6} wrap align="center" className="quick-add" style={{ marginTop: filters.length ? 8 : 0 }}>
          <Typography.Text type="secondary">添加筛选项</Typography.Text>
          {COMMON_FILTERS.filter((id) => !filters.some((c) => cDim(c) === id)).map((id) => (
            <Button key={id} size="small" type="dashed" icon={<PlusOutlined />}
              onClick={() => editCarrier((x) => setObjectConditions(x, [...objectFilters(x), id === 'D05-08' ? { ...dimCond(id), op: 'eq', value: '在职' } : dimCond(id)], objectThresholds(x)))}>{dimName(id)}</Button>
          ))}
          <Select aria-label="添加其他筛选项" size="small" showSearch optionFilterProp="label" style={{ width: 170 }} popupMatchSelectWidth={false} placeholder="其他筛选项…" value={null}
            options={FILTER_DIMS.filter((d) => !COMMON_FILTERS.includes(d.id) && !filters.some((c) => cDim(c) === d.id)).map((d) => ({ value: d.id, label: `${d.name}（${d.group}）` }))}
            onChange={(id: string | null) => { if (id) editCarrier((x) => setObjectConditions(x, [...objectFilters(x), dimCond(id)], objectThresholds(x))); }} />
        </Flex>
        {strengthRows('filter')}
      </Block>

      <Block title="参加门槛" hint="对象须先达到的指标要求，对子方案全部奖励项生效">
        <ConditionBuilder value={{ ...carrier.participants.eligibility, items: thresholds }} scope={{ measures: carrier.measures, dimensionIds: thresholdDims, pickMeasure }} lockLogic hideAdd emptyText=""
          onChange={(g) => editCarrier((x) => setObjectConditions(x, objectFilters(x), g.items))} />
        <Flex gap={6} wrap align="center" className="quick-add" style={{ marginTop: thresholds.length ? 8 : 0 }}>
          <Typography.Text type="secondary">添加门槛</Typography.Text>
          <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => pickMeasure(id => editCarrier(s => {
            const condition: Condition = { id: newId('c'), field: { kind: 'measure', measureId: id }, op: 'gte' };
            setObjectConditions(s, objectFilters(s), [...objectThresholds(s), condition]);
          }))}>从指标库选择</Button>
          <ThresholdShortcuts scheme={carrier} update={editCarrier} />
          <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => editCarrier(x => {
            const rule: ConditionGroup = { id: newId('g'), logic: 'or', label: '人员条件组合', items: [1, 2].map(() =>
              ({ id: newId('c'), field: { kind: 'measure', measureId: '' }, op: 'gte' })) };
            setObjectConditions(x, objectFilters(x), [...objectThresholds(x), rule]);
          })}>自定义人员门槛</Button>
        </Flex>
        {strengthRows('threshold')}
        {picker && <IndicatorPickModal open={!builder} title="选择参加门槛指标" initialSearch={picker.search} use="eligibility" orgId={m.orgId} channel={m.channel}
          onClose={() => setPicker(null)} onPick={applyPick} onCreate={seed => setBuilder({ seed })} />}
        {builder && <IndicatorBuilder open seed={builder.seed} defaultChannel={m.channel} schemeOrgId={m.orgId} onClose={() => setBuilder(null)} onUseExisting={ci => applyPick({ kind: 'custom', ci })}
          onSaved={id => {
            const ci = boot().lc.indicators.find(item => item.id === id);
            setBuilder(null);
            if (ci?.status === 'active') applyPick({ kind: 'custom', ci });
            else message.info('指标已保存，启用后可引用');
          }} />}
      </Block>

      <Block title="业绩认定" hint="业绩按哪个日期归属、签收与回单截止"
        extra={carrier.policy ? <Strength ruleKey="policy" /> : undefined}>
        {!policyOpen
          ? <Flex gap={8} align="center" wrap>
            <Typography.Text type={carrier.policy ? undefined : 'secondary'}>{carrier.policy ? policyText(carrier.policy, carrier) : '不统一规定，由各子方案设置'}</Typography.Text>
            <Button size="small" type="link" style={{ padding: 0 }} onClick={() => setPolicyOpen(true)}>{carrier.policy ? '修改' : '设置'}</Button>
            {carrier.policy && <Button size="small" type="link" danger style={{ padding: 0 }} onClick={() => editCarrier((x) => { x.policy = undefined; x.basic.milestones = []; })}>取消统一规定</Button>}
          </Flex>
          : <>
            <TimeRuleForm scheme={carrier} update={editCarrier} />
            <Button size="small" type="link" style={{ padding: 0, marginTop: 6 }} onClick={() => setPolicyOpen(false)}>收起</Button>
          </>}
      </Block>

      <Block title="保单范围" hint="计入哪些保单；指标自身限定了的以指标为准">
        <ConditionList value={policyRules.rest} scope={{ dimensionIds: [...new Set([...PRODUCT_DIM_IDS, ...policyRules.rest.map(cDim)])] }} hideAdd emptyText="" onChange={policyRules.setRest} />
        {policyRules.rows}
        <Flex gap={6} wrap align="center" className="quick-add" style={{ marginTop: product.length ? 8 : 0 }}>
          <Typography.Text type="secondary">添加</Typography.Text>
          {policyRules.chips}
          {PRODUCT_COMMON_IDS.filter((id) => !productUsed.has(id)).map((id) => (
            <Button key={id} size="small" type="dashed" icon={<PlusOutlined />} onClick={() => editCarrier((x) => setProductScope(x, [...(x.productScope ?? []), dimCond(id)]))}>{dimName(id)}</Button>
          ))}
          <Select aria-label="其他保单属性" size="small" showSearch optionFilterProp="label" style={{ width: 150 }} popupMatchSelectWidth={false} placeholder="其他保单属性…" value={null}
            options={PRODUCT_DIM_IDS.filter((id) => !productUsed.has(id) && !PRODUCT_COMMON_IDS.includes(id)).map((id) => ({ value: id, label: dimName(id) }))}
            onChange={(id: string | null) => { if (id) editCarrier((x) => setProductScope(x, [...(x.productScope ?? []), dimCond(id)])); }} />
        </Flex>
        {strengthRows('product')}
      </Block>

      <div className="block-title"><b>{GROUP_NAME.settle}</b><span>怎么发、什么情况下追回</span></div>
      <Block title="兑现方式" hint="不选即不统一规定" extra={st.method ? <Strength ruleKey="method" /> : undefined}>
        <Flex gap={16} wrap align="center">
          <Radio.Group optionType="button" value={st.method ?? undefined}
            onChange={(e) => editCarrier((x) => { x.settlement.method = e.target.value; if (e.target.value === 'reimburse') x.settlement.channels = ['费用报销']; })}
            options={SETTLE_METHODS.map((x) => ({ value: x.value, label: x.label }))} />
          {st.method && <Button size="small" type="link" danger style={{ padding: 0 }} onClick={() => editCarrier((x) => { x.settlement.method = null; })}>取消统一规定</Button>}
        </Flex>
      </Block>

      <Block title="兑现通道" hint={st.method === 'reimburse' ? '报销制使用费用报销' : '未指定时，由子方案选择'} extra={st.channels.length > 0 && st.method !== 'reimburse' ? <Strength ruleKey="channels" /> : undefined}>
        <Checkbox.Group value={st.channels} disabled={st.method === 'reimburse'}
          onChange={(v) => edit(r => {
            if (!r.carrier.settlement.channels.length && v.length) r.strength.channels = 'lock';
            r.carrier.settlement.channels = v as Scheme['settlement']['channels'];
          })}
          options={PAY_CHANNELS.map((x) => ({ value: x.value, label: x.label }))} />
      </Block>

      <Block title="计税方式" hint="仅对奖励到人的子方案适用" extra={st.taxConfirmed ? <Strength ruleKey="tax" /> : undefined}>
        <Flex gap={12} align="center" wrap>
          <Checkbox checked={!!st.taxConfirmed} onChange={(e) => editCarrier((x) => { x.settlement.taxConfirmed = e.target.checked; })}>统一规定</Checkbox>
          <Select style={{ width: 180 }} disabled={!st.taxConfirmed} value={st.tax} options={TAX_MODES.filter((x) => x.value !== '不涉及').map((x) => ({ value: x.value, label: x.label }))}
            onChange={(v) => editCarrier((x) => { x.settlement.tax = v; })} />
        </Flex>
      </Block>

      <Block title="兑现凭证" hint="兑现时须提供的证明材料" extra={st.evidence.length || st.evidenceNote?.trim() ? <Strength ruleKey="evidence" /> : undefined}>
        <Select aria-label="兑现凭证" mode="multiple" style={{ width: '100%' }} value={st.evidence} placeholder="不统一规定"
          options={[...EVIDENCE_OPTIONS, ...st.evidence.filter((v) => !EVIDENCE_OPTIONS.some((x) => x.value === v)).map((v) => ({ value: v, label: v }))].map((x) => ({ value: x.value, label: x.label }))}
          onChange={(v) => editCarrier((x) => { x.settlement.evidence = v; })} />
        <Input.TextArea aria-label="凭证细节要求" style={{ marginTop: 8 }} autoSize={{ minRows: 1, maxRows: 3 }} value={st.evidenceNote} placeholder="凭证细节要求（选填），如：照片须带水印，签到表须负责人签字"
          onChange={(e) => editCarrier((x) => { x.settlement.evidenceNote = e.target.value || undefined; })} />
      </Block>

      <Block title="退出、追回与补还" hint="离职、退保、违规等情形如何处理">
        <Table size="small" rowKey="id" pagination={false} dataSource={st.clawbacks} locale={{ emptyText: '不统一规定' }} columns={[
          { title: '触发情形', width: 190, render: (_v, c) => <Select style={{ width: 176 }} value={c.trigger} popupMatchSelectWidth={false}
            options={[...CLAWBACK_TRIGGERS, ...(CLAWBACK_TRIGGERS.some((x) => x.value === c.trigger) ? [] : [{ value: c.trigger, label: c.trigger }])].map((x) => ({ value: x.value, label: x.label }))}
            onChange={(v) => editCarrier((x) => { const row = x.settlement.clawbacks.find((y) => y.id === c.id); if (row) row.trigger = v; })} /> },
          { title: '处理方式', width: 180, render: (_v, c) => <Select style={{ width: 166 }} value={c.action} popupMatchSelectWidth={false}
            options={[...CLAWBACK_ACTIONS, ...(CLAWBACK_ACTIONS.some((x) => x.value === c.action) ? [] : [{ value: c.action, label: c.action }])].map((x) => ({ value: x.value, label: x.label }))}
            onChange={(v) => editCarrier((x) => { const row = x.settlement.clawbacks.find((y) => y.id === c.id); if (row) row.action = v; })} /> },
          { title: '说明', render: (_v, c) => <Input size="small" value={c.note} onChange={(e) => editCarrier((x) => { const row = x.settlement.clawbacks.find((y) => y.id === c.id); if (row) row.note = e.target.value || undefined; })} /> },
          { title: '强度', width: 200, render: (_v, c) => <Strength ruleKey={`clawback:${c.id}`} /> },
          { title: '', width: 40, render: (_v, c) => <Button size="small" type="text" aria-label="删除" icon={<DeleteOutlined />} onClick={() => editCarrier((x) => { x.settlement.clawbacks = x.settlement.clawbacks.filter((y) => y.id !== c.id); })} /> },
        ]} />
        <Button size="small" type="dashed" icon={<PlusOutlined />} style={{ marginTop: 6 }}
          onClick={() => editCarrier((x) => { x.settlement.clawbacks.push({ id: newId('cb'), trigger: '退保/失效', action: '按实际重算、追回差额' }); })}>添加</Button>
        {st.clawbacks.some((c) => c.trigger === '离职/解约') && <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>“离职/解约”只对奖励到人的子方案适用。</div>}
      </Block>

      <Block title="解释与修订" extra={st.interpretation?.trim() ? <Strength ruleKey="interpretation" /> : undefined}>
        <Input value={st.interpretation} placeholder="如：方案以 OA 正式文件为准，由分公司营销拓展部负责解释和修订"
          onChange={(e) => editCarrier((x) => { x.settlement.interpretation = e.target.value; })} />
      </Block>

      <div className="block-title"><b>子方案之间</b><span>同一对象同时符合多个子方案时怎么发、合计发多少</span></div>
      <Block title="子方案之间的关系" hint="未列出的子方案之间可以兼得">
        <ConfigProvider componentDisabled={kidOptions.length < 2}>
          <Table size="small" rowKey="id" pagination={false} dataSource={draft.relations} locale={{ emptyText: kidOptions.length < 2 ? '主方案下有两个以上规则配置型子方案后可设置' : '未设置，子方案之间可以兼得' }} columns={[
            { title: '子方案', render: (_v, r: Relation) => <Select style={{ width: '100%' }} value={r.a || undefined} placeholder="选择子方案" options={kidOptions.filter((o) => o.value !== r.b)} onChange={(v) => edit((d) => { const row = d.relations.find((y) => y.id === r.id); if (row) row.a = v; })} /> },
            { title: '关系', width: 130, render: (_v, r: Relation) => <Select style={{ width: 116 }} value={r.relation} options={[{ value: 'exclusive', label: RELATION_NAME.exclusive }, { value: 'highest', label: RELATION_NAME.highest }]} onChange={(v) => edit((d) => { const row = d.relations.find((y) => y.id === r.id); if (row) row.relation = v; })} /> },
            { title: '子方案', render: (_v, r: Relation) => <Select style={{ width: '100%' }} value={r.b || undefined} placeholder="选择子方案" options={kidOptions.filter((o) => o.value !== r.a)} onChange={(v) => edit((d) => { const row = d.relations.find((y) => y.id === r.id); if (row) row.b = v; })} /> },
            { title: '说明', width: 180, render: (_v, r: Relation) => <Input size="small" value={r.note} onChange={(e) => edit((d) => { const row = d.relations.find((y) => y.id === r.id); if (row) row.note = e.target.value || undefined; })} /> },
            { title: '', width: 40, render: (_v, r: Relation) => <Button size="small" type="text" aria-label="删除" icon={<DeleteOutlined />} onClick={() => edit((d) => { d.relations = d.relations.filter((y) => y.id !== r.id); })} /> },
          ]} />
          <Button size="small" type="dashed" icon={<PlusOutlined />} style={{ marginTop: 6 }} onClick={() => edit((d) => { d.relations.push({ id: newId('rl'), a: '', b: '', relation: 'exclusive' }); })}>添加</Button>
        </ConfigProvider>
      </Block>

      <Block title="子方案默认设置" hint="填入尚未设置的草稿，子方案可调整">
        <Flex gap={12} wrap align="center">
          <Checkbox checked={!!draft.defaults?.crossPolicy} onChange={e => edit(r => {
            r.defaults = { ...r.defaults, crossPolicy: e.target.checked ? 'allBoth' : undefined };
          })}>与同期其他方案默认可兼得</Checkbox>
          <span>子方案预算超出时</span>
          <Select aria-label="子方案默认超出处理" allowClear placeholder="由子方案设置" style={{width: 220}}
            value={draft.defaults?.overflow} options={OVERFLOW_OPTIONS.map(x => ({value:x.value,label:x.label}))}
            onChange={v => edit(r => { r.defaults = { ...r.defaults, overflow: v }; })} />
        </Flex>
      </Block>
      <Block title="主方案总额上限" hint="全部子方案合计发放不超过该金额；不填即不设上限">
        <Flex gap={12} wrap align="center">
          <InputNumber aria-label="主方案总额上限" style={{ width: 200 }} min={0} precision={2} value={draft.cap?.amount ?? null} placeholder="金额（元）"
            formatter={(v) => `${v ?? ''}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
            onChange={(v) => edit((d) => { d.cap = v ? { amount: v, overflow: d.cap?.overflow ?? null } : undefined; })} />
          <Select aria-label="超出时的处理方式" style={{ width: 320 }} disabled={!draft.cap?.amount} value={draft.cap?.overflow ?? undefined} placeholder="超出时的处理方式"
            options={OVERFLOW_OPTIONS.map((x) => ({ value: x.value, label: x.label }))}
            onChange={(v) => edit((d) => { if (d.cap) d.cap.overflow = v; })} />
          {(() => { const use = masterCapUsage({ ...m, rules: draft }, kids.map((k) => k.s)); return use ? <Typography.Text type={use.over ? 'danger' : 'secondary'}>子方案预算合计 {yuan(use.total)} 元{use.over ? '，已超过上限' : ''}</Typography.Text> : null; })()}
        </Flex>
      </Block>
    </Drawer>
  );
}
