import { Descriptions, Tag } from 'antd';
import type { CustomIndicator, IndicatorDef, IndicatorLevel } from '@/types/scheme';
import { useLC } from '@/store/lifecycle';
import { defLines, LEVEL_TEXT, STATUS_TEXT } from '@/utils/indicatorLib';

const LEVEL_COLOR: Record<IndicatorLevel, string> = { hq: 'blue', org: 'cyan', mine: 'default' };
export const LevelTag = ({ level }: { level: IndicatorLevel }) => <Tag color={LEVEL_COLOR[level]} variant="filled" style={{ marginInlineEnd: 0 }}>{LEVEL_TEXT[level]}</Tag>;
export const StatusTag = ({ status }: { status: CustomIndicator['status'] }) => <Tag color={STATUS_TEXT[status].color} style={{ marginInlineEnd: 0 }}>{STATUS_TEXT[status].text}</Tag>;

/** 口径全文 */
export function DefView({ def, paramRefs, compact }: { def: IndicatorDef; paramRefs?: Record<string, string>; compact?: boolean }) {
  const { lc } = useLC();
  const lines = defLines(def, lc.indicators, paramRefs);
  if (compact) return <div className="def-lines">{lines.map((x) => <div key={x.label}><span className="def-label">{x.label}</span>{x.text}</div>)}</div>;
  return <Descriptions size="small" column={1} bordered styles={{ label: { width: 110 } }} items={lines.map((x) => ({ key: x.label, label: x.label, children: x.text }))} />;
}
