/** 版本对比：选择两个版本，基本要素与逐奖励项规则并排对照，有调整的项标出 */
import { useEffect, useState } from 'react';
import { Alert, Button, Flex, Modal, Select, Switch, Tag, Typography } from 'antd';
import { useStore } from '@/store';
import { useLC } from '@/store/lifecycle';
import { versionDiff, versionScheme } from '@/utils/planCenter';
import { versionState } from '@/utils/lc';
import type { Runtime } from '@/types/lifecycle';
import type { Scheme } from '@/types/scheme';

const STATE_COLOR = { 一致: 'default', 有调整: 'gold', 新增: 'green', 删除: 'red' } as const;

export function VersionCompare({ open, onClose, scheme, rt, pair }: { open: boolean; onClose: () => void; scheme: Scheme; rt: Runtime; /** 初始对比的两个版本号 */ pair?: [number, number] }) {
  const { lc, today } = useLC();
  const { schemes } = useStore();
  const versions = [...rt.versions].sort((a, b) => a.version - b.version);
  const last = versions[versions.length - 1]?.version ?? scheme.version;
  const [a, setA] = useState(pair?.[0] ?? versions[versions.length - 2]?.version ?? last);
  const [b, setB] = useState(pair?.[1] ?? last);
  const [onlyDiff, setOnlyDiff] = useState(false);
  useEffect(() => { if (open && pair) { setA(pair[0]); setB(pair[1]); } }, [open, pair?.[0], pair?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  const sa = versionScheme(schemes, scheme, rt, lo), sb = versionScheme(schemes, scheme, rt, hi);
  const diff = sa && sb ? versionDiff(lc, rt, { v: lo, s: sa }, { v: hi, s: sb }) : undefined;
  const options = versions.map((v) => ({ value: v.version, label: `v${v.version}　${v.effective} 起生效　${versionState(rt, v.version, today)}` }));
  const head = (v: number) => { const rec = versions.find((x) => x.version === v); return <div className="trial-compare-head">v{v}<Typography.Text type="secondary" style={{ fontSize: 12.5, fontWeight: 400, marginLeft: 8 }}>{rec?.effective} 起生效 · {rec ? versionState(rt, v, today) : ''}</Typography.Text></div>; };
  const rewards = diff?.rewards.filter((r) => !onlyDiff || r.state !== '一致') ?? [];

  return (
    <Modal title={`版本对比 · ${scheme.basic.name}`} open={open} width={1040} footer={<Button onClick={onClose}>关闭</Button>} onCancel={onClose} destroyOnHidden>
      <Flex gap={12} align="center" wrap style={{ marginBottom: 12 }}>
        <Select style={{ width: 300 }} value={a} onChange={setA} options={options} />
        <span className="muted">对比</span>
        <Select style={{ width: 300 }} value={b} onChange={setB} options={options} />
        <span style={{ marginLeft: 'auto' }}><Switch size="small" checked={onlyDiff} onChange={setOnlyDiff} />　只看有调整的项</span>
      </Flex>
      {lo === hi && <Alert type="info" showIcon title="请选择两个不同的版本进行对比。" />}
      {lo !== hi && !diff && <Alert type="warning" showIcon title="所选版本未留存规则配置，无法对比。" />}
      {lo !== hi && diff && <>
        <Alert style={{ marginBottom: 12 }} type={diff.changed ? 'warning' : 'success'} showIcon
          title={diff.changed ? `v${lo} 与 v${hi} 共有 ${diff.changed} 处不同` : `v${lo} 与 v${hi} 的基本要素与奖励规则一致`}
          description={diff.notes.length ? <div>{diff.notes.map((t, i) => <div key={i}>{t}</div>)}</div> : undefined} />
        <div className="trial-compare" style={{ gridTemplateColumns: '120px 1fr 1fr', gap: '0 20px' }}>
          <div className="trial-compare-head">对比项</div>{head(lo)}{head(hi)}
          {diff.basics.filter((x) => !onlyDiff || x.changed).map((x) => (
            <div key={x.label} style={{ display: 'contents' }}>
              <div style={{ padding: '6px 0', color: '#6b7280' }}>{x.label}</div>
              <div style={{ padding: '6px 0' }}>{x.a}</div>
              <div style={{ padding: '6px 0', background: x.changed ? '#fffbe6' : undefined }}>{x.b}{x.changed && <Tag color="gold" style={{ marginInlineStart: 8 }}>有调整</Tag>}</div>
            </div>
          ))}
          {rewards.map((r, i) => (
            <div key={r.key} style={{ display: 'contents' }}>
              <div style={{ padding: '10px 0', borderTop: '1px solid #f2f3f5' }}><b>{i + 1}. {r.name}</b><div><Tag color={STATE_COLOR[r.state]} style={{ marginTop: 4 }}>{r.state}</Tag></div></div>
              <div className="narr-line" style={{ padding: '10px 0', borderTop: '1px solid #f2f3f5' }}>{r.a ?? <Typography.Text type="secondary">该版本没有此奖励项</Typography.Text>}</div>
              <div className="narr-line" style={{ padding: '10px 0', borderTop: '1px solid #f2f3f5', background: r.state !== '一致' ? '#fffbe6' : undefined }}>{r.b ?? <Typography.Text type="secondary">该版本已删除此奖励项</Typography.Text>}</div>
            </div>
          ))}
          {!rewards.length && <div style={{ gridColumn: '1 / -1', padding: '12px 0' }} className="muted">{onlyDiff ? '奖励规则没有调整。' : '未设置奖励项。'}</div>}
        </div>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12.5, margin: '12px 0 0' }}>变更只向后生效：统计期止日在新版本生效日期之前的期次仍按旧版本计算；兑现单上记录所引用的版本号。</Typography.Paragraph>
      </>}
    </Modal>
  );
}
