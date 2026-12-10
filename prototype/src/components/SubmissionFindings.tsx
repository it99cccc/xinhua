import { Typography } from 'antd';
import type { Scheme } from '@/types/scheme';
import { schemeCapActive, type Issue } from '@/utils/checks';
import { carryoverLines, firstComeLines, rewardNarrative } from '@/utils/describe';
import { dataAvailability } from '@/utils/dataReadiness';
import type { Master } from '@/types/lifecycle';
import { deviations } from '@/utils/masterRules';

export function SubmissionFindings({ scheme, warnings, warningTitle = '提交时需说明', master }: { scheme: Scheme; warnings: Issue[]; warningTitle?: string; master?: Master }) {
  const adjusted = deviations(scheme, master);
  const availability = dataAvailability(scheme);
  const pending = scheme.pending.filter((item) => !item.resolved);
  const cap = scheme.settlement.schemeCap;
  const capOrder = [...carryoverLines(cap), ...(schemeCapActive(scheme) ? firstComeLines(cap) : [])];
  return (
    <div className="submission-findings">
      <Typography.Text type="secondary">{availability.text}</Typography.Text>
      {availability.inputs.length > 0 && <ul>
        {availability.inputs.map((input) => <li key={input.key}>
          {input.kind} · {input.name.trim() || '名称待填写'} · {input.location}
          {input.copiedPending && ' · 适用范围待核对'}
        </li>)}
      </ul>}
      {warnings.length > 0 && <>
        <Typography.Text strong>{warningTitle}</Typography.Text>
        <ul>{warnings.map((warning, index) => <li key={index}>{warning.text}</li>)}</ul>
      </>}
      {adjusted.length > 0 && <>
        <Typography.Text strong>与主方案规定不一致（{adjusted.length} 项）</Typography.Text>
        <ul>{adjusted.map((d) => <li key={d.key}>主方案规定：{d.from}；本方案：{d.now}；原因：{d.reason}</li>)}</ul>
      </>}
      {pending.length > 0 && <>
        <Typography.Text strong>待明确事项</Typography.Text>
        <ul>{pending.map((item) => <li key={item.id}>{item.text}</li>)}</ul>
      </>}
      {scheme.rewards.length > 0 && <details className="submission-reward-review">
        <summary>奖励与兑现规则</summary>
        {scheme.rewards.map((reward) => <div key={reward.id} className="submission-reward">
          <Typography.Text strong>{reward.name}</Typography.Text>
          {rewardNarrative(reward, scheme).map(({ title, lines }) => <div key={title} className="submission-reward-section">
            <Typography.Text type="secondary">{title}</Typography.Text>
            <ul>{lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
          </div>)}
        </div>)}
        {capOrder.length > 0 && <div className="submission-reward">
          <Typography.Text strong>方案总额控制</Typography.Text>
          <ul>{capOrder.map((line) => <li key={line}>{line}</li>)}</ul>
        </div>}
      </details>}
    </div>
  );
}
