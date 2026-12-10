import { useState } from 'react';
import { Button, DatePicker, Flex, Input, InputNumber, Select, Typography } from 'antd';
import dayjs from 'dayjs';
import type { PolicyRule, Scheme } from '@/types/scheme';
import { appliesCutoff, checkPolicyDateRecord, isDate, policyDateProblems } from '@/utils/policyDates';
import { useLocked } from './ConditionBuilder';

type Basis = NonNullable<PolicyRule['basis']>;
interface Props {
  scheme: Scheme;
  rule: PolicyRule;
  options: { value: string; label: string }[];
  onChange: (apply: (rule: PolicyRule) => void) => void;
}
const asDay = (s?: string | null) => isDate(s) ? dayjs(s) : null;

export function PolicyDateExceptions({ scheme, rule, options, onChange }: Props) {
  const locked = useLocked();
  const window = rule.additionalDateWindow;
  const cutoff = rule.coolingCutoff;
  const [previewBasis, setPreviewBasis] = useState<Basis>('承保日');
  const [dates, setDates] = useState<Partial<Record<Basis,string>>>({});
  const [coolingEnd, setCoolingEnd] = useState('');
  const [calendarText, setCalendarText] = useState('');
  const calendar = new Map<string, boolean>();
  let invalidCalendar = false;
  for (const line of calendarText.trim().split(/\r?\n/).filter(Boolean)) {
    const [date, type, ...extra] = line.trim().split(/[,，\t ]+/);
    if (!isDate(date) || (type !== '0' && type !== '1') || extra.length || calendar.has(date)) invalidCalendar = true;
    else calendar.set(date, type === '1');
  }
  const {periodStart, periodEnd} = scheme.basic;
  const errors = policyDateProblems(rule);
  const bases = [...new Set([rule.basis ?? previewBasis, window?.basis].filter((v): v is Basis => !!v))];
  const object = scheme.participants.objectType;
  const preview = (window || cutoff) && periodStart && periodEnd && Object.keys(dates).length && !errors.length
    ? checkPolicyDateRecord(rule, { dates, coolingEnd }, {start:periodStart,end:periodEnd}, object, periodEnd, calendar, previewBasis)
    : null;
  return <Flex vertical gap={8}>
    {window && <Flex align="center" gap={6} wrap>
      <span>补充计入期间</span>
      <DatePicker.RangePicker aria-label="补充计入期间" value={[asDay(window.start), asDay(window.end)]}
        onChange={days => onChange(r => { r.additionalDateWindow = { ...window, start:days?.[0]?.format('YYYY-MM-DD') ?? null, end:days?.[1]?.format('YYYY-MM-DD') ?? null }; })} />
      <span>另按</span><Select aria-label="补充归属日期" value={window.basis} options={options.filter(x => x.value !== rule.basis)}
        onChange={(basis:Basis) => onChange(r => { r.additionalDateWindow = { ...window, basis }; })} />
      {!locked && <Button type="link" onClick={() => onChange(r => { delete r.additionalDateWindow; })}>移除补充日期</Button>}
    </Flex>}
    {cutoff && <Flex align="center" gap={6} wrap>
      <Select aria-label="犹豫期要求适用对象" value={cutoff.audience}
        options={[{value:'all',label:'全部奖励'},{value:'person',label:'人员奖励'},{value:'org',label:'机构奖励'}]}
        onChange={(audience:typeof cutoff.audience) => onChange(r => { r.coolingCutoff = {...cutoff,audience}; })} />
      <span>犹豫期须在方案结束后</span>
      <InputNumber aria-label="犹豫期截止工作日数" min={0} precision={0} value={cutoff.days}
        onChange={days => onChange(r => { r.coolingCutoff = {...cutoff, days}; })} />
      <span>个公司工作日内届满</span>
      {!locked && <Button type="link" onClick={() => onChange(r => { delete r.coolingCutoff; })}>移除届满要求</Button>}
    </Flex>}
    {!locked && <Flex gap={8} wrap>
      {!window && <Button size="small" type="link" onClick={() => onChange(r => { r.additionalDateWindow = { start:null, end:null, basis:r.basis === '生效日' ? '承保日' : '生效日' }; })}>添加补充归属日期</Button>}
      {!cutoff && <Button size="small" type="link" onClick={() => onChange(r => { r.coolingCutoff = {days:null, audience:'all'}; })}>添加犹豫期届满要求</Button>}
    </Flex>}
    {(window || cutoff) && <details><summary>核对一张保单的日期</summary>
      <Flex vertical gap={6} style={{marginTop:8}}>
        {!rule.basis && <Flex align="center" gap={8}><span>指标使用的归属日期</span>
          <Select aria-label="核对指标归属日期" value={previewBasis} options={options} onChange={setPreviewBasis} /></Flex>}
        {bases.map(basis => <Flex key={basis} align="center" gap={8}><span>{basis}</span><DatePicker aria-label={'核对' + basis} value={asDay(dates[basis])}
          onChange={d => setDates({...dates,[basis]:d?.format('YYYY-MM-DD')})} /></Flex>)}
        {appliesCutoff(rule,object) && <>
          <Flex align="center" gap={8}><span>犹豫期届满日</span><DatePicker aria-label="核对犹豫期届满日" value={asDay(coolingEnd)}
            onChange={d => setCoolingEnd(d?.format('YYYY-MM-DD') ?? '')} /></Flex>
          <span>公司日历（从方案结束次日起，每行填日期和 1 或 0，1 为工作日）</span>
          <Input.TextArea aria-label="核对公司工作日历" rows={2} value={calendarText} onChange={e => setCalendarText(e.target.value)} />
        </>}
        {invalidCalendar ? <Typography.Text type="danger">请核对公司日历的日期、重复行和 0/1 标记。</Typography.Text> : preview &&
          <Typography.Text>{preview.included === null ? '待核对' : preview.included ? '计入' : '不计入'} · {preview.reason}</Typography.Text>}
      </Flex>
    </details>}
  </Flex>;
}
