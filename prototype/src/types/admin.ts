/**
 * 指标中心、基础配置与系统管理的管理类记录：申请、版本、变更留痕、审计日志等。
 * 挂在 LCState.admin 下；未保存过时取 mock/adminDemo.ts 的初始内容。
 */
import type { DocType, RoleKey } from './lifecycle';

/** 基础指标、筛选项的新增或调整申请 */
export interface LibRequest {
  id: string;
  no: string;
  kind: '新增基础指标' | '调整基础指标' | '新增筛选项' | '调整筛选项';
  /** 调整类申请对应的基础指标或筛选项编码 */
  targetId?: string;
  title: string;
  reason: string;
  /** 申请人（用户 id） */
  by: string;
  time: string;
  status: '待处理' | '已处理';
  result?: '采纳' | '不采纳';
  reply?: string;
  handledBy?: string;
  handledAt?: string;
}

/** 参数版本：修改即生成新版本；from 晚于业务日期的为待生效版本 */
export interface ParamVersion {
  v: number;
  value: string;
  from: string;
  to: string;
  by: string;
  at: string;
  note?: string;
  /** 待生效版本登记前，上一版本原定的截止日期（撤销时恢复） */
  prevTo?: string;
  cancelled?: boolean;
}

export interface SubjectRow { subject: string; account: string; costCenter: string }
/** 预算科目对照变更：财务维护、财务审核，审核通过后生效 */
export interface SubjectChange {
  id: string;
  kind: '新增' | '修改' | '删除';
  subject: string;
  before?: SubjectRow;
  after?: SubjectRow;
  note: string;
  by: string;
  at: string;
  status: '待审核' | '已生效' | '已退回';
  reviewer?: string;
  reviewedAt?: string;
  reply?: string;
}

export interface FlowChange { time: string; user: string; docType: DocType; text: string }

/** 登录与授权审计 */
export interface AuditLog {
  id: string;
  time: string;
  kind: '登录' | '退出' | '登录失败' | '授权变更' | '账号变更';
  user: string;
  org?: string;
  ip?: string;
  detail: string;
}

/** 用户在本系统内的状态与岗位调整 */
export interface UserState { off?: boolean; role?: RoleKey; at: string; by: string; note?: string }

export interface IfaceHandle { time: string; user: string; action: string; note: string }

export interface AdminState {
  requests: LibRequest[];
  paramVersions: Record<string, ParamVersion[]>;
  subjectChanges: SubjectChange[];
  flowLog: FlowChange[];
  audit: AuditLog[];
  users: Record<string, UserState>;
  ifaceHandled: Record<string, IfaceHandle>;
}
