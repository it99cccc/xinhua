import { Button, Typography } from 'antd';
import { activeIndicators, commonIndicators } from '@/mock/library';
import { useLC } from '@/store/lifecycle';
import type { CatalogIndicator } from '@/utils/indicatorLib';
import { IndicatorSelectionDialog } from './IndicatorSelectionDialog';

const purposeLabel = { source: '构建来源', gate: '计入门槛', formula: '计算公式', count: '达标统计' };

export function BuilderIndicatorPicker({ catalog, purpose, onPick, onClose }: {
  catalog: CatalogIndicator[];
  purpose: keyof typeof purposeLabel;
  onPick: (item: CatalogIndicator) => void;
  onClose: () => void;
}) {
  const { lc } = useLC();
  const entries = new Map(catalog.map(item => [item.id, item]));
  const action = ({ id }: { id: string }) => {
    const item = entries.get(id)!;
    if (purpose !== 'source' && item.unavailable) return <Typography.Text type="secondary">{item.unavailable}</Typography.Text>;
    return <Button size="small" type="primary" onClick={() => onPick(item)}>{purpose === 'formula' ? '插入' : '选取'}</Button>;
  };
  return <IndicatorSelectionDialog open title={`选择指标 · 用于${purposeLabel[purpose]}`} zIndex={1350} onClose={onClose}
    common={commonIndicators.filter(i => entries.get(i.id)?.kind === 'common')}
    custom={lc.indicators.filter(i => entries.get(i.id)?.kind === 'custom')}
    base={activeIndicators.filter(i => entries.get(i.id)?.kind === 'base')}
    commonAction={action} customAction={action} baseAction={action} />;
}
