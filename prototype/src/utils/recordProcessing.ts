import type { RecordProcessingSpec, RecordStep } from '@/types/scheme';

export function usesResultList(rule: RecordProcessingSpec): boolean {
  return rule.useResultList ?? Boolean(rule.listName.trim());
}

export const RECORD_STEP_LABELS: Record<RecordStep['kind'], string> = {
  dedupe: '去重（多条只计一次）',
  countGroup: '按组核对数量',
  exclude: '按清单排除',
};

// 逻辑字段用于配置与预览，供数方另行映射实际列名。旧草稿仍可显示原字段。
export const GROUP_FIELDS = [
  { value: 'directGroupId', label: '直辖营业组编号' },
  { value: 'orgId', label: '机构编号' },
  { value: 'outletId', label: '网点编号' },
];
export const DISTINCT_FIELDS = [
  { value: 'personId', label: '人员编号' },
  { value: 'policyId', label: '保单号' },
  { value: 'customerId', label: '客户编号' },
];
export const isPersonKey = (key: string) => key === 'personId' || key === '人员编号';
export const isDirectGroupKey = (key: string) => key === 'directGroupId' || key === '直辖营业组编号';

export function recordStepProblems(step: RecordStep): string[] {
  switch (step.kind) {
    case 'dedupe':
      return [
        !step.key.trim() && '选择按谁去重',
        !step.scope && '选择去重范围',
        !step.orderBy.trim() && '填写排序字段',
        !step.keep && '选择保留哪条记录',
      ].filter((message): message is string => !!message);
    case 'countGroup':
      return [
        !step.groupKey.trim() && '填写分组标识',
        !step.distinctKey.trim() && '填写组内计数标识',
        (step.min == null || !Number.isSafeInteger(step.min) || step.min <= 0) && '填写大于零的整数门槛',
      ].filter((message): message is string => !!message);
    case 'exclude':
      return [
        !step.key.trim() && '填写匹配标识',
        !step.listName.trim() && '填写排除清单名称',
      ].filter((message): message is string => !!message);
  }
}

export function recordStepText(step: RecordStep, qualifyingMeasureName?: string): string {
  const field = (value: string) => value.trim() || '未填写';
  switch (step.kind) {
    case 'dedupe': {
      const scope = step.scope === 'all' ? '统计期间内跨统计对象' : step.scope === 'perObject' ? '每个统计对象内' : '范围待选';
      const keep = step.keep === 'first' ? '首条' : step.keep === 'last' ? '末条' : '待选记录';
      return `${scope}按${field(step.key)}去重，按${field(step.orderBy)}升序取${keep}并保留原记录归属。同序处理：${step.tieBreak.trim() || '待核定'}`;
    }
    case 'countGroup': {
      const groupLabel = GROUP_FIELDS.find((item) => item.value === step.groupKey)?.label ?? field(step.groupKey);
      const distinct = DISTINCT_FIELDS.find((item) => item.value === step.distinctKey)?.label ?? field(step.distinctKey);
      const leader = step.leaderPolicy === 'include' ? '，主管按同一条件计入' : step.leaderPolicy === 'exclude' ? '，主管不计入' : '';
      const group = `按${groupLabel}分组`;
      if (step.qualifyingMeasure) {
        const qualification = qualifyingMeasureName ?? '待选组内人员口径';
        return `先按「${qualification}」筛选达标人员。再${group}，按${distinct}去重${leader}，达到 ${step.min ?? '未填写'} 人时，该组计入一次`;
      }
      return `${group}，组内不同${distinct}${leader}，达到 ${step.min ?? '未填写'} 个时，该组计入一次`;
    }
    case 'exclude':
      return `按${field(step.key)}匹配「${field(step.listName)}」，排除命中的明细`;
  }
}

