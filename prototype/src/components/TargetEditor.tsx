/**
 * 方案目标编辑（公共组件，P03 基本信息）
 * 目标 = 引用本方案指标 + 目标名称 + 目标值（统一 / 分机构）。
 * 指标与参与条件、奖励项共用同一份引用清单（scheme.measures）和同一个选择指标窗口：本方案已引用的直接选，其余“＋ 从指标库选择…”。
 * 统计范围为方案范围，期间默认跟随方案，也可单独设置。目标用于执行监控和事后评价。
 */
import { useState } from 'react';
import { Button, DatePicker, Form, Input, Modal, Segmented, Select, Space, Typography } from 'antd';
import { ImportOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { PeriodSpec, Scheme, SchemeTarget } from '@/types/scheme';
import { fmtNum, measureName, periodText } from '@/utils/describe';
import { parseOrgTargetTable, targetIssueLevel, targetScopeOrgIds, type OrgTargetImport } from '@/utils/targetRate';
import { orgName } from '@/mock/library';
import { refName } from '@/utils/indicatorLib';
import { ParamInput } from './common';
import { useMeasureHub } from './MeasureHub';
import { PERIOD_AGG_LABEL, caliberList, defaultPeriodAgg, measureNature, periodAggOptions, wholeMonths } from '@/utils/fixedRules';
import type { Measure } from '@/types/scheme';

const NEW = '__new__';

export const blankTarget = (id: string): SchemeTarget => ({ id, label: '', measureId: '', value: { kind: 'single', value: null }, unit: '' });

export function TargetModal({ open, value, scheme, onClose, onSave }: { open: boolean; value: SchemeTarget | null; scheme: Scheme; onClose: () => void; onSave: (t: SchemeTarget, period: PeriodSpec | null, periodAgg: Measure['periodAgg'] | null) => void }) {
  const hub = useMeasureHub();
  const [t, setT] = useState<SchemeTarget | null>(value);
  const [lookup,setLookup]=useState('');
  const [paste, setPaste] = useState(false);
  const [lastId, setLastId] = useState(value?.id);
  const [period, setPeriod] = useState(() => scheme.measures.find((m) => m.id === value?.measureId)?.period ?? null);
  /** 目标实际值的统计方式（累计 / 期末 / 月均），null = 按指标性质默认 */
  const [agg, setAgg] = useState<Measure['periodAgg'] | null>(() => scheme.measures.find((m) => m.id === value?.measureId)?.periodAgg ?? null);
  if (value?.id !== lastId) {
    setLastId(value?.id);
    setT(value);
    setPeriod(scheme.measures.find((m) => m.id === value?.measureId)?.period ?? null);
    setAgg(scheme.measures.find((m) => m.id === value?.measureId)?.periodAgg ?? null);
  }
  if (!t) return null;
  // 就地新选用的指标保存后才出现在 scheme.measures 中：出现后补齐单位与默认名称
  const picked = scheme.measures.find((x) => x.id === t.measureId);
  if (picked) {
    const unit = t.unit || picked.unitLabel;
    const label = t.label || refName(picked);
    if (unit !== t.unit || label !== t.label) setT({ ...t, unit, label });
  }
  const isNew = !scheme.basic.targets.some((x) => x.id === t.id);
  const periodMode = !period || period.mode === 'scheme' ? 'scheme' : period.mode === 'fixed' ? 'fixed' : 'saved';
  const ready = !!t.measureId && !!t.label.trim() && (period?.mode !== 'fixed' || !!(period.start && period.end && period.start <= period.end));

  /** 选定指标：单位随指标带出；名称未手改过时取指标口径名 */
  const pick = (id: string) => {
    const m = scheme.measures.find((x) => x.id === id);
    if (!m) { setT((cur) => (cur ? { ...cur, measureId: id, unit: '' } : cur)); return; }
    setT((cur) => {
      if (!cur) return cur;
      const prev = scheme.measures.find((x) => x.id === cur.measureId);
      const autoLabel = !cur.label || (prev && cur.label === refName(prev));
      return { ...cur, measureId: id, unit: m.unitLabel, label: autoLabel ? refName(m) : cur.label };
    });
  };

  return (
    <Modal title={isNew ? '添加方案目标' : '编辑方案目标'} open={open} onCancel={onClose} width={760} okText="确定" okButtonProps={{ disabled: !ready }}
      onOk={() => onSave(t, period, agg)}>
      <Form layout="vertical">
        <Form.Item label="衡量指标" required>
          <Select aria-label="衡量指标" showSearch={{ onSearch:setLookup, filterOption:(input,option)=>option?.value===NEW || String(option?.label ?? '').toLowerCase().includes(input.toLowerCase()) }} placeholder="选择指标" value={t.measureId || undefined}
            onChange={(v) => {
              if (v === NEW) { hub?.openNew(pick, { kind: 'target' },undefined,lookup.trim()); setLookup(''); return; }
              pick(v);
            }}
            options={[
              ...caliberList(scheme).filter((c) => !c.members.some((x) => x.id === t.measureId)).map((c) => ({ value: c.rep.id, label: measureName({ ...c.rep, scopeId: 'self', period: undefined }, scheme.measures) })),
              ...(t.measureId && scheme.measures.some((x) => x.id === t.measureId) ? [{ value: t.measureId, label: measureName({ ...scheme.measures.find((x) => x.id === t.measureId)!, scopeId: 'self', period: undefined }, scheme.measures) }] : []),
              ...(hub && !hub.readonly ? [{ value: NEW, label: lookup.trim() ? '在指标库搜索「'+lookup.trim()+'」' : '＋ 从指标库选择…' }] : []),
            ]} />
        </Form.Item>
        <Form.Item label="目标名称" required>
          <Input aria-label="目标名称" value={t.label} maxLength={30} showCount onChange={(e) => setT({ ...t, label: e.target.value })} />
        </Form.Item>
        <Form.Item label="目标统计期间" required>
          <Select aria-label="目标统计期间" value={periodMode} onChange={(mode) => setPeriod(mode === 'fixed' ? { mode: 'fixed', start: null, end: null } : null)}
            options={[
              { value: 'scheme', label: '跟随方案期间' },
              { value: 'fixed', label: '指定起止日期' },
              ...(periodMode === 'saved' && period ? [{ value: 'saved', label: periodText(period, scheme) }] : []),
            ]} />
          {period?.mode === 'fixed' && <DatePicker.RangePicker
            placeholder={['目标统计起日', '目标统计止日']}
            style={{ marginTop: 8, width: '100%' }}
            value={[period.start ? dayjs(period.start) : null, period.end ? dayjs(period.end) : null]}
            onChange={(dates) => setPeriod({ mode: 'fixed', start: dates?.[0]?.format('YYYY-MM-DD') ?? null, end: dates?.[1]?.format('YYYY-MM-DD') ?? null })} />}
        </Form.Item>
        {picked && periodAggOptions(measureNature({ ...picked, name: measureName(picked, scheme.measures) })).length > 0 && (() => {
          const nature = measureNature({ ...picked, name: measureName(picked, scheme.measures) });
          const def = defaultPeriodAgg(nature);
          const months = wholeMonths(scheme, period ?? undefined);
          return <Form.Item label="目标统计方式" extra="月均 = 各自然月数值之和 ÷ 月数，适用于由完整自然月组成且跨月的统计期间。">
            <Select aria-label="目标统计方式" style={{ width: 240 }} value={agg ?? def}
              options={periodAggOptions(nature).map((v) => ({ value: v, label: `${PERIOD_AGG_LABEL[v]}${v === def ? '（默认）' : ''}`, disabled: v === 'monthAvg' && !months && agg !== 'monthAvg' }))}
              onChange={(v) => setAgg(v === def ? null : v)} />
          </Form.Item>;
        })()}
        <Form.Item label="目标值" required extra="可统一设值，或通过右侧机构按钮按机构下达；分机构目标也可从表格粘贴导入。">
          <Space wrap>
            <ParamInput value={t.value} unit={t.unit} width={200} orgIds={targetScopeOrgIds(scheme)} onChange={(v) => setT({ ...t, value: v })} />
            {!hub?.readonly && <Button size="small" icon={<ImportOutlined />} onClick={() => setPaste(true)}>粘贴机构目标表</Button>}
          </Space>
        </Form.Item>
        {scheme.participants.objectType === 'person' && t.value.kind === 'byOrg' && <Form.Item label="人员取所属机构的层级"
          extra="奖励对象为人员时，目标达成率取其所属机构的达成率。默认取目标下达的那一级。">
          <Select aria-label="人员取所属机构的层级" style={{ width: 240 }} value={t.personLevel ?? ''}
            options={[{ value: '', label: `目标下达的层级${targetIssueLevel(t) ? `（${targetIssueLevel(t)}）` : ''}` },
              ...(['分公司', '中支'] as const).filter((l) => l !== targetIssueLevel(t)).map((l) => ({ value: l, label: `所属${l}` }))]}
            onChange={(v) => setT({ ...t, personLevel: (v || undefined) as SchemeTarget['personLevel'] })} />
        </Form.Item>}
        <Form.Item label="目标来源说明" extra="选填，如“年计划×25%”“分公司上报目标”。">
          <Input aria-label="目标来源说明" value={t.basisNote} maxLength={60} placeholder="选填" onChange={(e) => setT({ ...t, basisNote: e.target.value || undefined })} />
        </Form.Item>
      </Form>
      <OrgTargetPaste open={paste} unit={t.unit} orgIds={targetScopeOrgIds(scheme)} onClose={() => setPaste(false)}
        onApply={(rows) => {
          const prev = t.value.kind === 'byOrg' ? t.value : undefined;
          const ids = new Set(rows.map((r) => r.orgId));
          setT({ ...t, value: { kind: 'byOrg', defaultValue: prev?.defaultValue ?? null,
            rows: [...rows.map((r) => ({ orgId: r.orgId, value: r.value })), ...(prev?.rows.filter((r) => !ids.has(r.orgId)) ?? [])] } });
          setPaste(false);
        }} />
    </Modal>
  );
}

/** 粘贴两列表格（机构名称、目标值），按名称匹配本方案适用机构；匹配不上的行列出提示 */
export function OrgTargetPaste({ open, unit, orgIds, onClose, onApply }: { open: boolean; unit: string; orgIds: string[]; onClose: () => void; onApply: (rows: OrgTargetImport['rows']) => void }) {
  const [text, setText] = useState('');
  const [scale, setScale] = useState(unit === '元' ? 10000 : 1);
  const parsed = parseOrgTargetTable(text, orgIds, scale);
  const sum = parsed.rows.reduce((a, r) => a + r.value, 0);
  const missing = orgIds.filter((id) => !parsed.rows.some((r) => r.orgId === id));
  return (
    <Modal title="粘贴机构目标表" open={open} onCancel={onClose} width={640} okText="导入" okButtonProps={{ disabled: !parsed.rows.length }}
      onOk={() => { onApply(parsed.rows); setText(''); }} destroyOnHidden>
      <Typography.Paragraph type="secondary" style={{ fontSize: 12.5 }}>从表格复制两列：机构名称、目标值，每行一个机构；可带表头和“合计”行。机构名称按本方案适用机构匹配（“杭州”“杭州中支”均可）。</Typography.Paragraph>
      {unit === '元' && <Space style={{ marginBottom: 8 }}><Typography.Text>表中数值单位</Typography.Text>
        <Segmented size="small" value={scale} options={[{ value: 10000, label: '万元' }, { value: 1, label: '元' }]} onChange={(v) => setScale(Number(v))} /></Space>}
      <Input.TextArea aria-label="机构目标表" autoSize={{ minRows: 6, maxRows: 12 }} value={text} onChange={(e) => setText(e.target.value)} placeholder={'机构\t目标值\n杭州\t1245\n温州\t713'} />
      {text.trim() && <div style={{ marginTop: 10, fontSize: 12.5 }}>
        <div>已匹配 {parsed.rows.length} 家，合计 {fmtNum(sum, unit)}{parsed.total != null && <>；表中合计 {fmtNum(parsed.total, unit)}{Math.abs(parsed.total - sum) > 0.01 && <Typography.Text type="warning">，与分机构合计不一致</Typography.Text>}</>}</div>
        {parsed.unmatched.length > 0 && <Typography.Text type="danger" style={{ display: 'block' }}>未匹配到机构：{parsed.unmatched.join('；')}</Typography.Text>}
        {parsed.duplicates.length > 0 && <Typography.Text type="warning" style={{ display: 'block' }}>重复行（取第一行）：{parsed.duplicates.join('、')}</Typography.Text>}
        {parsed.rows.length > 0 && missing.length > 0 && <Typography.Text type="warning" style={{ display: 'block' }}>表中未列出：{missing.map(orgName).join('、')}（导入后保留原取值）</Typography.Text>}
      </div>}
    </Modal>
  );
}
