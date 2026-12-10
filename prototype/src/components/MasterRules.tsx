/**
 * 子方案中“继承自主方案的通用规则”的呈现。
 *   统一执行：带锁显示，不可修改；
 *   默认沿用：带锁显示，可“调整”（须填写原因），调整后按本方案设置执行，可“恢复沿用”；
 *   不适用：只对人员有意义的规则，在奖励对象为机构的子方案中置灰说明。
 * 规则内容在主方案维护；这里不提供修改规则本身的入口。
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Flex, Input, Modal, Tag, Tooltip, Typography } from 'antd';
import { LockOutlined } from '@ant-design/icons';
import { useScheme } from '@/pages/scheme/SchemeShell';
import { useLC } from '@/store/lifecycle';
import { clock } from '@/store/boot';
import {
  SECTION_NAME, STRENGTH_NAME, overrideRule, restoreRule, shownRules, staleMasterRules, type InheritedRule, type RuleSection,
} from '@/utils/masterRules';

/** 本方案继承的规则，以及按规则键判断是否由主方案管住 */
export function useInherited() {
  const { scheme, master, update, readonly } = useScheme();
  const { user } = useLC();
  const rules = useMemo(() => shownRules(scheme, master), [scheme, master]);
  const heldKeys = useMemo(() => new Set(rules.filter((r) => r.state === 'locked' || r.state === 'default').map((r) => r.key)), [rules]);
  const [asking, setAsking] = useState<{ rule: InheritedRule; reason: string } | null>(null);
  const held = (key?: string) => !!key && heldKeys.has(key);
  const rule = (key: string) => rules.find((r) => r.key === key);
  const restore = (key: string) => { if (master && !readonly) update((x) => restoreRule(x, master, key)); };
  const confirm = () => {
    if (!asking || !master || !asking.reason.trim()) return;
    const { rule: r, reason } = asking;
    update((x) => overrideRule(x, master, r.key, reason, { at: clock(), by: `${user.name}（${user.dept}）` }));
    setAsking(null);
  };
  /** “调整”窗口：放在页面任意位置一次 */
  const dialog = (
    <Modal title="调整主方案默认规定" open={!!asking} okText="确认调整" cancelText="取消" okButtonProps={{ disabled: !asking?.reason.trim() }}
      onOk={confirm} onCancel={() => setAsking(null)}>
      {asking && <>
        <Typography.Paragraph style={{ marginBottom: 8 }}>
          主方案规定：<b>{SECTION_NAME[asking.rule.section]}</b>　{[asking.rule.name !== SECTION_NAME[asking.rule.section] ? asking.rule.name : '', asking.rule.text].filter(Boolean).join(' ')}
        </Typography.Paragraph>
        <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>调整后这一项按本方案的设置执行；调整原因随方案送审，审批时单独列出。</Typography.Paragraph>
        <Input.TextArea aria-label="调整原因" rows={3} maxLength={200} showCount autoFocus value={asking.reason} placeholder="填写调整原因（必填）"
          onChange={(e) => setAsking((a) => (a ? { ...a, reason: e.target.value } : a))} />
      </>}
    </Modal>
  );
  return { rules, held, heldKeys, rule, master, readonly, ask: (r: InheritedRule) => setAsking({ rule: r, reason: '' }), restore, dialog };
}
export type Inherited = ReturnType<typeof useInherited>;

const SourceTag = ({ rule }: { rule: InheritedRule }) => (
  <Tooltip title={rule.strength === 'lock' ? '主方案统一执行，本方案不可修改' : '主方案默认规定，本方案可调整，须填写原因'}>
    <Tag variant="filled" color={rule.strength === 'lock' ? 'blue' : 'gold'} style={{ marginInlineEnd: 0 }}>主方案{rule.strength === 'lock' ? '统一' : '默认'}</Tag>
  </Tooltip>
);

/** 已调整的规则：原规定、原因、恢复沿用 */
function AdjustedNote({ rule, inh }: { rule: InheritedRule; inh: Inherited }) {
  return (
    <div className="master-note">
      已调整主方案默认规定（原：{[rule.name !== SECTION_NAME[rule.section] ? rule.name : '', rule.text].filter(Boolean).join(' ')}）。原因：{rule.override?.reason}
      {!inh.readonly && <Button size="small" type="link" style={{ padding: '0 0 0 8px', height: 'auto' }} onClick={() => inh.restore(rule.key)}>恢复沿用</Button>}
    </div>
  );
}

/** 列表类规则（筛选、门槛、保单范围、追回）的继承行 */
export function InheritedRows({ inh, sections, naText }: { inh: Inherited; sections: RuleSection[]; naText?: string }) {
  const rows = inh.rules.filter((r) => sections.includes(r.section));
  if (!rows.length) return null;
  return (
    <div className="master-rows">
      {rows.map((r) => (r.state === 'adjusted'
        ? <AdjustedNote key={r.key} rule={r} inh={inh} />
        : <Flex key={r.key} gap={8} align="center" wrap className={`cond-row master-row${r.state === 'na' ? ' na' : ''}`}>
          <span className="rule-name locked"><LockOutlined style={{ color: '#9ca3af', marginRight: 6 }} />{r.name}</span>
          {r.text && <span className="carried-val">{r.text}</span>}
          {r.state === 'na'
            ? <span className="from">主方案规定 · {naText ?? (r.audience === 'org' ? '仅适用于机构，本方案不适用' : '仅适用于人员，本方案不适用')}</span>
            : <>
              <SourceTag rule={r} />
              {r.state === 'default' && !inh.readonly && <Button size="small" type="link" style={{ padding: 0 }} onClick={() => inh.ask(r)}>调整</Button>}
            </>}
        </Flex>))}
    </div>
  );
}

/**
 * 单值类规则（业绩认定、兑现方式、计税、凭证、解释与修订）：
 * 由主方案管住时显示规定内容；否则显示本方案自己的控件（children）。
 */
export function HeldValue({ inh, ruleKey, children, text }: { inh: Inherited; ruleKey: string; children: ReactNode; text?: ReactNode }) {
  const r = inh.rule(ruleKey);
  if (!r || r.state === 'na') return <>{children}</>;
  if (r.state === 'adjusted') return <>{children}<AdjustedNote rule={r} inh={inh} /></>;
  return (
    <div className="master-held">
      <LockOutlined style={{ color: '#9ca3af' }} />
      <span>{text ?? r.text}</span>
      <SourceTag rule={r} />
      {r.state === 'default' && !inh.readonly && <Button size="small" type="link" style={{ padding: 0 }} onClick={() => inh.ask(r)}>调整</Button>}
    </div>
  );
}

/** 页面顶部的继承说明 */
export function MasterRulesBanner({ inh, sections }: { inh: Inherited; sections: RuleSection[] }) {
  const { scheme } = useScheme();
  const m = inh.master;
  const rows = inh.rules.filter((r) => sections.includes(r.section));
  const stale = staleMasterRules(scheme, m);
  if (!m || (!rows.length && !stale)) return null;
  const count = (f: (r: InheritedRule) => boolean) => rows.filter(f).length;
  const parts = [
    count((r) => r.state === 'locked') ? `${STRENGTH_NAME.lock} ${count((r) => r.state === 'locked')} 条` : '',
    count((r) => r.state === 'default' || r.state === 'adjusted') ? `${STRENGTH_NAME.default} ${count((r) => r.state === 'default' || r.state === 'adjusted')} 条${count((r) => r.state === 'adjusted') ? `（已调整 ${count((r) => r.state === 'adjusted')} 条）` : ''}` : '',
    count((r) => r.state === 'na') ? `不适用 ${count((r) => r.state === 'na')} 条` : '',
  ].filter(Boolean).join('、');
  return (
    <Alert type={stale ? 'warning' : 'info'} showIcon style={{ marginBottom: 12 }}
      title={<span>
        {rows.length > 0 && <>本页有 {rows.length} 条规则继承自主方案「<Link to={`/plans/${m.id}`}>{m.name}</Link>」：{parts}。带锁的内容在主方案维护，本方案不重复配置。</>}
        {stale && <span>{rows.length > 0 ? ' ' : ''}主方案通用规则已更新到第 {stale.to} 版，本方案仍按{stale.from ? `第 ${stale.from} 版` : '提交时的设置'}执行；需要按新规则执行时请发起方案变更。</span>}
      </span>} />
  );
}
