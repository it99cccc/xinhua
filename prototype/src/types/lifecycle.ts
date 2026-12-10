/**
 * 方案全生命周期数据结构：主方案、子方案运行信息、单据与审批、预算池与流水、接口记录、系统设置。
 * 子方案的规则配置沿用 types/scheme.ts 的 Scheme；本文件只描述配置之外的管理信息。
 */
import type { CapOverflow, Channel, ChannelRouting, CustomIndicator, ID, Scheme } from './scheme';

export type RoleKey = 'handler' | 'deptHead' | 'finance' | 'budget' | 'leader' | 'admin';

export interface User {
  id: ID;
  name: string;
  role: RoleKey;
  orgId: ID;
  dept: string;
  /** 渠道岗位限定渠道；财务、预算、负责人不限渠道 */
  channel?: Channel;
}

export interface Attachment { name: string; kind: string; by: string; at: string; sourceDocId?: ID }

export interface SharedBudget {
  id: ID;
  name: string;
  amount: number;
  schemeIds: ID[];
}

/** 主方案：对应一份签报，承载总体目标与预算汇总，不参与计算与兑现 */
export interface Master {
  id: ID;
  code: string;
  name: string;
  orgId: ID;
  channel: Channel;
  channelRouting?: ChannelRouting;
  periodStart: string;
  periodEnd: string;
  goal: string;
  targets: { label: string; value: number | null; unit: string }[];
  /** 上级方案编码（总分承接） */
  parentCode?: string;
  attachments: Attachment[];
  createdBy: string;
  createdAt: string;
  /** 通用规则：对全部子方案统一生效，子方案继承（utils/masterRules.ts） */
  rules?: MasterRules;
  sharedBudgets?: SharedBudget[];
}

/** 规则强度：lock 统一执行（子方案不可改）/ default 默认沿用（子方案可调整，须说明原因） */
export type RuleStrength = 'lock' | 'default';

/**
 * 主方案通用规则。规则内容存放在一个与子方案同结构的“载体”里，只使用其中对全部奖励生效的部分：
 *   对象与范围类：participants.eligibility（人员/机构筛选、参加门槛，及门槛用到的 measures）、policy 与截止节点、productScope
 *   兑现与控制类：settlement.method/channels、tax（taxConfirmed 为真时生效）、evidence/evidenceNote、clawbacks、interpretation
 * 奖励对象、奖励项、奖励标准不在主方案设置；口径类规则归指标。
 */
export interface MasterRules {
  /** 每次保存递增；子方案提交立项后停在当时的版本 */
  version: number;
  updatedAt?: string;
  updatedBy?: string;
  carrier: Scheme;
  /** 规则键 → 强度；未登记为统一执行 */
  strength: Record<string, RuleStrength>;
  /** 子方案之间的关系：未列出的子方案之间可重复享受 */
  relations: { id: ID; a: ID; b: ID; relation: 'exclusive' | 'highest'; note?: string }[];
  /** 填充子方案未登记的值。子方案可自行调整。 */
  defaults?: { crossPolicy?: 'allBoth'; overflow?: CapOverflow };
  /** 主方案总额上限：全部子方案合计不超过 */
  cap?: { amount: number | null; overflow: CapOverflow | null };
}

/** 子方案运行信息（与 Scheme 一一对应，键为 Scheme.id） */
export interface Runtime {
  executionRule?: { costAhead: number; targetLag: number; roiThreshold: number; roiBaseline?: number; version: number; effectiveAt: string; by: string };
  ruleHistory?: NonNullable<Runtime['executionRule']>[];
  deliveries?: { id: string; version: number; orgId: string; channel: string; at: string; by: string; status: '已送达' | '失败'; recipients: string[]; reason?: string }[];
  schemeId: ID;
  masterId: ID;
  /** 建立方案的两个入口，与方案分类无关：rule = 规则配置（系统按规则计算兑现）；ledger = 台账登记（只登记基础信息与规则说明，兑现时导入兑现清单） */
  kind: 'rule' | 'ledger';
  poolId?: ID;
  /** 现行预算 = 原立项预算 + 已批准追加 − 已批准调减；恒等于 预算占用 + 已释放（结余、终止、追回释放） */
  estimate: number | null;
  /** 原立项预算（立项审批通过时的批复数，此后不变） */
  origEstimate?: number | null;
  /** 方案变更单批准的变更后预算；与现行预算不一致且尚未办理预算调整时，提示办理追加或调减 */
  targetBudget?: number | null;
  /** 产出目标（元）：主方案的保费类目标按各子方案预算占比分摊到本子方案；同一主方案下各子方案合计不超过主方案目标 */
  outputTarget?: number | null;
  reserved: number;
  occupied: number;
  accrued: number;
  settled: number;
  released: number;
  clawed: number;
  publishedAt?: string;
  /** 版本记录：base 为该版本的测算基数（立项预算或变更后预算），兑现按统计期止日所处版本计算 */
  versions: { version: number; snapshotId?: ID; docId?: ID; effective: string; note: string; base?: number }[];
  /** 已完成兑现的期次 */
  settledPeriods: string[];
  ledger?: { /** 规则说明（定性文字）；有值表示按“基础信息 + 规则说明”登记 */ rule?: string; item: string; quota: number | null; unitPrice: number | null; actualQuota?: number | null; actualAmount?: number | null };
  terminate?: { kind: '全部终止' | '部分终止'; date: string; docId: ID };
  crossYear?: string;
  supplement?: string;
  evalDocId?: ID;
  events: { time: string; text: string; user?: string; docId?: ID }[];
}

export type DocType = 'initiation' | 'change' | 'adjust' | 'allocate' | 'accrual' | 'settle' | 'clawback' | 'terminate' | 'evaluate';
/** voided = 已作废（进入过审批的单据作废后留痕；从未提交的草稿直接删除） */
export type DocStatus = 'draft' | 'approving' | 'approved' | 'rejected' | 'withdrawn' | 'voided';

export interface Step {
  name: string;
  role: RoleKey;
  orgId: ID;
  userId?: ID;
  status: 'wait' | 'current' | 'approved' | 'rejected';
  time?: string;
  comment?: string;
}

export interface PolicyPayment {
  policyNo: string;
  measure: number;
  amount: number;
}

export interface SettleRow {
  rewardName?: string;
  policies?: PolicyPayment[];
  policySplit?: 'byPerformance';
  id: ID;
  agentCode: string;
  name: string;
  org: string;
  team: string;
  measure: number;
  measureUnit: string;
  tier: string;
  amount: number;
  adjust: number;
  reason?: string;
  /** 预算超出按配置折算时：原应兑金额与折算系数（amount 为折后应兑） */
  raw?: number;
  factor?: number;
}

export interface InitiationItem {
  schemeId: ID;
  poolId: ID;
  amount: number;
  schemeName?: string;
  resubmittedDocId?: ID;
  draftDeleted?: true;
}

export interface DocPayload {
  accrualKind?: 'monthly' | 'temporary';
  accrualCutoff?: string;
  accrualTrigger?: string;
  accrualKey?: string;
  accrualDetails?: { id: string; schemeId: string; version: number; agentCode: string; name: string; org: string; item: string; businessNo: string; due: number; settled: number; amount: number; source: string }[];
  accrualSnapshots?: { schemeId: string; version: number; cutoff: string; due: number; occupied: number; settled: number; previous: number; uncovered: number }[];
  /* 立项 */
  items?: InitiationItem[];
  resubmittedFrom?: ID[];
  crossYear?: string;
  supplement?: string;
  /* 变更 */
  draftId?: ID;
  effective?: string;
  reason?: string;
  amountBefore?: number | null;
  amountAfter?: number | null;
  changes?: string[];
  /* 预算调整 / 下拨 */
  adjustKind?: '追加' | '调减' | '调剂';
  poolId?: ID;
  toPoolId?: ID;
  lines?: { orgId: ID; amount: number; poolId?: ID }[];
  /* 预提 */
  month?: string;
  accrual?: { schemeId: ID; poolId: ID; basis: '实际数' | '预估数'; calc: number; prev: number; final: number; reason?: string;
    /** 生成时的已兑现金额与可预提上限；审批通过时按当时已兑现重新核定，核定前金额记入 submitted */
    settledAt?: number; cap?: number; submitted?: number; recheck?: string }[];
  voucher?: string;
  /* 兑现 */
  period?: string;
  /** 统计期止日 */
  periodEnd?: string;
  final?: boolean;
  version?: number;
  source?: 'auto' | 'import';
  importNote?: string;
  people?: number;
  orgRows?: { org: string; people: number; amount: number }[];
  rows?: SettleRow[];
  pay?: 'none' | 'pending' | 'pushed';
  /** 生成兑现单时按适用方案版本取得的发放通道。旧单据可无此字段。 */
  payChannels?: Scheme['settlement']['channels'];
  batchId?: ID;
  evalSummary?: { label: string; value: string }[];
  /** 预算超出按子方案配置折算：raw 原应兑合计、room 可兑现额度、factor 折算系数、cut 压降金额（不挂账、不补发） */
  scale?: { mode: 'prorate' | 'truncate'; raw: number; room: number; factor: number; cut: number };
  /** 下期抵扣：本期兑现带出的前期追回抵扣行（从实发金额中扣减，不影响预算核销金额） */
  offsets?: { docId: ID; no: string; amount: number }[];
  /** 零兑现结清已确认 */
  zeroConfirmed?: boolean;
  /* 追回 */
  settleDocId?: ID;
  method?: '扣佣' | '追款' | '下期抵扣';
  clawRows?: { agentCode: string; name: string; policyNo: string; amount: number; reason: string; rowId?: ID }[];
  /* 终止 */
  terminateKind?: '全部终止' | '部分终止';
  date?: string;
  keep?: number;
  /* 评价 */
  metrics?: EvalMetrics;
  conclusion?: string;
  rating?: '优秀' | '良好' | '一般' | '较差';
  suggestion?: string;
  /** 评价（结构化，utils/evaluation.ts）：系统建议等级、等级调整理由、存在问题、后续同类方案建议、是否推荐入方案库 */
  sysRating?: '优秀' | '良好' | '一般' | '较差';
  ratingReason?: string;
  problems?: string;
  followUp?: '续做' | '调整' | '停止';
  recommend?: boolean;
  recommendNote?: string;
}

export interface Doc {
  id: ID;
  no: string;
  type: DocType;
  title: string;
  orgId: ID;
  channel: Channel;
  masterId?: ID;
  schemeIds: ID[];
  amount: number;
  status: DocStatus;
  createdBy: ID;
  createdAt: string;
  submittedAt?: string;
  finishedAt?: string;
  note?: string;
  steps: Step[];
  payload: DocPayload;
  attachments: Attachment[];
  log: { time: string; user: string; action: string; comment?: string }[];
  /** 报送次数（首次提交为 1，退回或撤回后在原单重新提交时递增） */
  round?: number;
  /** 历次报送的审批轨迹（退回或撤回后归档） */
  history?: { round: number; submittedAt?: string; endedAt?: string; outcome: '退回' | '撤回'; steps: Step[]; note?: string; attachments?: Attachment[] }[];
}

export interface Pool {
  id: ID;
  orgId: ID;
  channel: Channel;
  subject: string;
  year: number;
}

export type Bucket = 'total' | 'reserved' | 'occupied' | 'accrued' | 'settled' | 'released';

export interface Entry {
  id: ID;
  poolId: ID;
  time: string;
  kind: string;
  d: Partial<Record<Bucket, number>>;
  schemeId?: ID;
  docId?: ID;
  by: string;
  note?: string;
}

export interface IfaceLog {
  id: ID;
  poolId?: ID;
  time: string;
  system: '预算管理系统' | 'SAP' | '佣金系统' | '智慧投产分析平台' | '统一身份认证平台' | '财务数据集市';
  direction: '接收' | '推送';
  biz: string;
  ref?: string;
  docId?: ID;
  summary: string;
  amount?: number;
  status: '成功' | '待回执' | '失败';
  receipt?: string;
}

export interface PayBatch {
  id: ID;
  no: string;
  month: string;
  orgId: ID;
  channel: Channel;
  docIds: ID[];
  people: number;
  amount: number;
  time: string;
  by: string;
  status: '已推送' | '已回执';
  ifaceId: ID;
}

export interface Template {
  id: ID;
  name: string;
  fromSchemeId: ID;
  subCategory: string;
  scene: string;
  highlights: string;
  by: string;
  at: string;
  uses: number;
  /** 以下为方案库字段（utils/schemeLibrary.ts），均为可选；未登记状态的历史模板视为已发布 */
  status?: '待审核' | '已发布' | '已停用';
  version?: number;
  /** 来源机构、渠道 */
  orgId?: ID;
  channel?: Channel;
  /** 适用渠道、适用机构类型 */
  channels?: Channel[];
  orgTypes?: string[];
  /** 使用注意 */
  cautions?: string;
  /** 引用时是否保留源方案的金额档位 */
  keepAmounts?: boolean;
  /** 入库时的效果证据（取自源方案评价单） */
  evidence?: { rating?: string; metrics: EvalMetrics; docId?: ID };
  review?: { by: string; at: string; result: '通过' | '不予入库'; comment?: string };
  /** 引用记录：新方案 → 模板 */
  refs?: { schemeId: ID; version?: number; by: string; at: string; orgId: ID }[];
  /** 标记为“本机构常用”的机构 */
  favorites?: ID[];
  history?: { version: number; at: string; by: string; note: string }[];
  /** 所属方案库：hq 总公司方案库（全辖可见可引用）/ org 本机构方案库（来源分公司及下辖可见可引用）；未登记的按来源机构推导 */
  level?: 'hq' | 'org';
  /** 推荐至总公司方案库、总公司采纳的记录（按时间先后）；orgId 始终为来源机构 */
  promotions?: { type: '推荐' | '采纳'; status: '待审核' | '通过' | '不通过'; by: string; byId?: ID; at: string; reason: string; review?: { by: string; at: string; comment?: string } }[];
}

export interface Notice{ id: ID; time: string; to: ID; text: string; link: string; read?: boolean }

export interface FlowNode {
  id: ID;
  name: string;
  role: RoleKey;
  /** self = 发起机构本级；branch = 所属分公司；hq = 总公司 */
  scope: 'self' | 'branch' | 'hq';
  /** 触发条件：不设 = 必经 */
  cond?: { kind: 'amountGte'; value: number } | { kind: 'fromLevel'; value: '分公司' | '中支' } | { kind: 'crossSubject' };
  /** 环节类型：不设 = 审批（须办理通过）；file = 报备（提交时送达并留痕，不阻断审批） */
  kind?: 'approve' | 'file';
  /** 停用：保留配置，新发起的单据不经过 */
  off?: boolean;
}

export interface ParamItem {
  id: ID;
  name: string;
  level: '公司级' | '机构级' | '方案级';
  owner: string;
  value: string;
  scope: string;
  from: string;
  to: string;
  source: '本系统维护' | '数据中台同步';
  /** 参数类别；未登记的按名称归类（utils/libadmin.ts） */
  category?: '折比' | '费率' | '阈值' | '其他';
}

export interface Settings {
  flows: Record<DocType, FlowNode[]>;
  perms: Record<RoleKey, string[]>;
  alert: { poolLow: number; costAhead: number; targetLag: number; approvalDays: number; evalDays: number };
  budget: { allowCrossSubject: boolean; allowCrossChannel: boolean; occupyAt: 'submit'; yearEndVoid: boolean };
  params: ParamItem[];
  subjectMap: { subject: string; account: string; costCenter: string }[];
}

export interface EvalMetrics {
  estimate: number;
  cost: number;
  budgetRate: number;
  outputLabel: string;
  outputUnit: string;
  output: number;
  targetLabel: string;
  target: number | null;
  actual: number | null;
  targetRate: number | null;
  /** 投产比 = 产出 / 投入 */
  roi: number;
  /** 投入强度 = 投入 / 产出 */
  intensity: number;
  people: number;
  reach: number;
  /** 同类（同方案子类）已评价方案的投产比均值；无同类已评价方案时为 0，以 benchmarkN 判断 */
  benchmarkRoi: number;
  /** 以下为新增字段：实际投入一律为已兑现净额（cost = gross − clawed） */
  gross?: number;
  clawed?: number;
  /** 产出为金额类时显示投产比；人数类只显示单位投入（元/人） */
  roiShown?: boolean;
  unitCost?: number | null;
  outputTarget?: number | null;
  benchmarkN?: number;
  benchmarkUnitCost?: number | null;
}

/** 预警记录：预警扫描时登记首次触发时间与通知对象，处置动作逐条留痕，条件不再满足时记解除时间（utils/monitor.ts） */
export interface AlertRecord {
  id: ID;
  /** 预警事项键（与 utils/insight.ts 的 Alert.key 一致） */
  key: string;
  rule: string;
  level: 'high' | 'mid';
  kind: string;
  title: string;
  object: string;
  /** 触发时的触发值与阈值 */
  desc: string;
  link: string;
  orgId: ID;
  channel?: string;
  schemeId?: ID;
  poolId?: ID;
  docId?: ID;
  firstAt: string;
  /** 责任人 */
  owner?: ID;
  /** 已通知的人员 */
  notified: ID[];
  closedAt?: string;
  closeNote?: string;
  actions: { time: string; userId: ID; user: string; kind: string; note: string; docId?: ID }[];
}

export interface LCState {
  masters: Master[];
  runtimes: Runtime[];
  docs: Doc[];
  pools: Pool[];
  entries: Entry[];
  ifaces: IfaceLog[];
  batches: PayBatch[];
  templates: Template[];
  notices: Notice[];
  logs: { time: string; user: string; action: string; target: string }[];
  settings: Settings;
  /** 指标中心：自定义指标 */
  indicators: CustomIndicator[];
  seq: number;
  /** 执行监控：预警记录与处置留痕（utils/monitor.ts） */
  alertRecords?: AlertRecord[];
  /** 指标中心申请、参数版本、科目对照变更、流程变更记录、审计日志、用户状态、接口人工处理（types/admin.ts；未保存时取 mock/adminDemo.ts 的初始内容） */
  admin?: import('./admin').AdminState;
}
