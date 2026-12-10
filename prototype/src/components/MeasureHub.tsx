/**
 * 指标引用
 *
 * 指标的口径（什么算数）在指标中心定义为自定义指标；方案录入时只引用，并在使用位置设置取值方式（统计谁、哪段时间）。
 * 方案目标、参与条件、奖励项各处都通过同一个“选择指标”窗口引用：本方案已引用的直接选，其余从指标库选；
 * 指标库中没有合适的指标时，在同一窗口进入“新建指标”，保存入库后回填到发起的位置。窗口由方案工作区外壳统一承载。
 *
 * 用途（MeasureUse）决定可选范围与默认取值：
 *   target       方案目标：列可汇总的指标，按方案范围合计，期间默认跟随方案
 *   eligibility  参与条件：按每个参与对象统计，默认方案期间
 *   reward       奖励项：默认统计对象本人，可选用“对象与范围”已登记的统计范围，默认该奖励项的统计期间
 * 页面通过 MeasureUseCtx 声明自己所处的用途，字段选择器打开窗口时自动带上，调用方不需要逐个传参。
 */
import { createContext, useContext } from 'react';
import type { Measure, MeasureUse, PeriodSpec, Scheme, ScopeRelation } from '@/types/scheme';
import type { Take } from '@/utils/fixedRules';

export interface MeasureHub {
  readonly: boolean;
  /** 打开“选择指标”窗口；seed 带有基础指标时直接引用该基础指标（条件下拉中选择数值型业绩字段时使用） */
  openNew: (onSaved?: (measureId: string) => void, use?: MeasureUse, seed?: Partial<Omit<Measure, 'id'>>, initialSearch?: string) => void;
  /** 查看所引用指标的口径，可更换指标、更新版本 */
  openEdit: (measureId: string, context?: { rewardId: string }) => void;
  confirmUnitChange: (previous: string | undefined, next: string | undefined, apply: () => void) => void;
  /** 当前方案（取值方式选择需要对象类型、方案期间等） */
  scheme: Scheme;
  /** 同口径、指定取值方式（统计范围、统计期间）的指标 id；不存在时新建，返回其 id */
  variant: (baseId: string, take: Take) => string;
  /** 在使用位置就地新增统计期间：登记到“对象与范围 · 统计期间”，确定后把可选用的期间交回调用处 */
  registerPeopleScope?: (relation: ScopeRelation) => string | undefined;
  newPeriod: (onAdded: (period: PeriodSpec) => void) => void;
}

export const MeasureHubCtx = createContext<MeasureHub | null>(null);

/** 不在方案工作区内（如指标中心）时返回 null，调用方据此隐藏“从指标库选择”入口 */
export const useMeasureHub = () => useContext(MeasureHubCtx);

/** 当前页面区域的指标用途（“对象与范围”页 = eligibility；奖励项配置页 = reward） */
export const MeasureUseCtx = createContext<MeasureUse | undefined>(undefined);
export const useMeasureUse = () => useContext(MeasureUseCtx);
