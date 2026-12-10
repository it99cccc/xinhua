/**
 * 基础指标的数据接入状态：来源系统已对接的为“已接入”；
 * 活动量、参会、征订等来源系统无逐笔记录的指标为“需导入数据”，由经办机构在兑现前导入。
 * 本文件登记上一版基础指标（IDX-xx）；现行基础本体与常用指标的接入状态随指标库生成（tools/build_library_v2.py 的 IMPORT_IDS：活动量类及出勤、参会、培训、客户拜访与活动、投标类本体为需导入）。
 */
import type { DataStatus } from '@/types/scheme';

const IMPORT_IDS = new Set(['IDX-26', 'IDX-27', 'IDX-28', 'IDX-29', 'IDX-33', 'IDX-55']);
export const indicatorDataStatus = (id: string): DataStatus => (IMPORT_IDS.has(id) ? 'import' : 'mapped');
