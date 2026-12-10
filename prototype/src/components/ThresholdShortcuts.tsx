import { useState } from 'react';
import { App, Button } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { boot } from '@/store/boot';
import type { Scheme } from '@/types/scheme';
import { attendanceSplit, objectFilters, objectThresholds, setObjectConditions } from '@/utils/fixedRules';
import { referBase, referCommon, referIndicator } from '@/utils/indicatorLib';
import { IndicatorBuilder, IndicatorPickModal, type BuilderSeed, type Picked } from './IndicatorKit';
import { newId } from './ConditionBuilder';

/** 主方案和子方案新增门槛共用同一个指标库，原有门槛仍读取方案中的原版本。 */
export function ThresholdShortcuts({ scheme, update }: { scheme: Scheme; update: (change: (s: Scheme) => void) => void }) {
  const [selecting, setSelecting] = useState(false);
  const [builder, setBuilder] = useState<{ seed?: BuilderSeed }>();
  const { message } = App.useApp();
  function add(pick: Picked, split = false) {
    const library = boot().lc.indicators;
    update(s => {
      const id = pick.kind === 'common' ? referCommon(s, pick.id)
        : pick.kind === 'custom' ? referIndicator(s, pick.ci, library) : referBase(s, pick.indicatorId);
      if (!id) return;
      const condition = split ? attendanceSplit(s, null, null, id)
        : { id: newId('c'), field: { kind: 'measure' as const, measureId: id }, op: 'gte' as const };
      setObjectConditions(s, objectFilters(s), [...objectThresholds(s), condition]);
    });
    setBuilder(undefined);
    setSelecting(false);
  }
  return <>
    <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => add({ kind: 'common', id: 'B-03' })}>出勤率</Button>
    <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => setSelecting(true)}>继续率</Button>
    <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => add({ kind: 'common', id: 'B-03' }, true)}>新人、非新人分设出勤率</Button>
    {selecting && <IndicatorPickModal open={!builder} title="选择继续率指标" initialSearch="继续率" use="eligibility" requiredUnit="%"
      orgId={scheme.basic.orgId} channel={scheme.basic.channel} onClose={() => setSelecting(false)} onPick={p => add(p)} onCreate={seed => setBuilder({seed})} />}
    {builder && <IndicatorBuilder open seed={builder.seed} defaultChannel={scheme.basic.channel} schemeOrgId={scheme.basic.orgId} onClose={() => setBuilder(undefined)}
      onUseExisting={ci => { if (ci.def.unitLabel === '%') add({kind:'custom', ci}); else message.info('继续率门槛需要百分比指标'); }}
      onSaved={id => {
        setBuilder(undefined);
        const ci = boot().lc.indicators.find(x => x.id === id);
        if (ci?.status === 'active' && ci.def.unitLabel === '%') add({kind:'custom', ci});
        else message.info(ci?.status === 'active' ? '指标已保存。继续率门槛需要百分比指标' : '指标启用后可用于门槛');
      }} />}
  </>;
}
