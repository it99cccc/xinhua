/** 方案全生命周期时间线：立项、变更、预算调整、预提、兑现、追回、终止、评价，可按事项筛选并下钻到单据 */
import { useState } from 'react';
import { Empty, Flex, Select, Tag, Timeline } from 'antd';
import { DocLink } from '@/components/lc';
import { LIFE_COLOR, lifeSummary, type LifeItem, type LifeKind } from '@/utils/planCenter';

const HEX: Record<string, string> = { blue: '#1d4ed8', gold: '#d97706', cyan: '#0891b2', geekblue: '#4f46e5', green: '#059669', volcano: '#ea580c', red: '#dc2626', purple: '#7c3aed' };

export function Lifeline({ items, limit, compact = false }: { items: LifeItem[]; limit?: number; compact?: boolean }) {
  const [kind, setKind] = useState<LifeKind | null>(null);
  const summary = lifeSummary(items);
  const populated = summary.filter((entry) => entry.n > 0);
  const shown = items.filter((x) => !kind || x.kind === kind);
  const list = limit ? shown.slice(-limit) : shown;
  if (!items.length) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无记录" />;
  return (
    <div>
      {compact && (!limit || items.length <= limit) && populated.length > 1 && (
        <Select aria-label="筛选记录类型" style={{ marginBottom: 14, width: 170 }} value={kind ?? '全部'}
          options={[{ value: '全部', label: `全部事项（${items.length}）` }, ...populated.map(({ kind, n }) => ({ value: kind, label: `${kind}（${n}）` }))]}
          onChange={(value: LifeKind | '全部') => setKind(value === '全部' ? null : value)} />
      )}
      {!compact && !limit && (
        <Flex gap={8} wrap style={{ marginBottom: 14 }}>
          <div onClick={() => setKind(null)} style={{ cursor: 'pointer', border: `1px solid ${kind ? '#e5e7eb' : '#1d4ed8'}`, borderRadius: 6, padding: '6px 12px', minWidth: 92, background: kind ? '#fff' : '#f0f5ff' }}>
            <div className="muted">全部</div><div style={{ fontSize: 18, fontWeight: 600 }}>{items.length}<span className="kpi-unit">条</span></div><div className="muted">{items[0]?.time.slice(0, 10)} 起</div>
          </div>
          {summary.map((x) => (
            <div key={x.kind} onClick={() => x.n && setKind(kind === x.kind ? null : x.kind)}
              style={{ cursor: x.n ? 'pointer' : 'default', border: `1px solid ${kind === x.kind ? HEX[LIFE_COLOR[x.kind]] : '#e5e7eb'}`, borderRadius: 6, padding: '6px 12px', minWidth: 92, background: kind === x.kind ? '#fafbff' : '#fff', opacity: x.n ? 1 : 0.55 }}>
              <div style={{ color: x.n ? HEX[LIFE_COLOR[x.kind]] : '#9ca3af', fontSize: 12.5 }}>{x.kind}</div>
              <div style={{ fontSize: 18, fontWeight: 600, color: x.n ? '#111827' : '#c0c4cc' }}>{x.n}<span className="kpi-unit">条</span></div>
              <div className="muted">{x.last ? `最近 ${x.last.slice(0, 10)}` : '未发生'}</div>
            </div>
          ))}
        </Flex>
      )}
      <Timeline items={[...list].reverse().map((e) => ({
        color: HEX[LIFE_COLOR[e.kind]],
        content: (
          <div>
            <div><Tag color={LIFE_COLOR[e.kind]} style={{ marginInlineEnd: 6 }}>{e.kind}</Tag>{e.text}{e.doc && <>　<DocLink doc={e.doc} /></>}</div>
            <div className="muted">{e.time}{e.user ? `　${e.user}` : ''}</div>
          </div>
        ),
      }))} />
    </div>
  );
}
