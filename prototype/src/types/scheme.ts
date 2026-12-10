/**
 * 方案配置 · 前端数据结构
 *
 * 配置主干（见 docs/方案配置主干设计说明.md）：一条奖励规则是一句话——
 *   对〔对象〕，在〔期间〕内，〔谁的〕〔什么业绩〕达到〔多少〕，奖励〔多少〕；多项奖励〔如何合并〕，〔何时、以何种方式发放〕。
 *   对象、统计范围 → participants；指标 → 指标中心（measures 只引用）；期间 → basic（奖励项只在不同时改）；
 *   条件与标准 → rewards；合并与发放 → settlement。对象即领取人，奖励项不再有计奖单位、领取人。
 *
 * 结构与九维的对应（每一维只在一处维护）：
 *   方案 Scheme（立项单位，独立预算、独立审批；对应 V3.1“子方案单独立项”，不设方案包层级）
 *     ├─ basic         基本信息                     D01
 *     ├─ participants  方案对象                     D02 对象码 + 方案级 D05（参与条件）
 *     ├─ measures      指标口径（方案级登记一份）   D03 计算基数 + D04 保单筛选（含 D04-27 期间基准类型）
 *     ├─ rewards[]     奖励项                       D02 计奖粒度 + 奖励项级 D05 + D06～D08
 *     └─ settlement    兑现与控制                   D06 兑现部分 + D09
 *
 * 奖励项配置区块（页面锚点见 utils/labels.ts ISSUE_FOCUS）：
 *   1 统计期间与计算周期（period / periodic）                                   reward-object
 *   2 本项条件（eligibility；方案级参与条件自动生效，不在此重复存储）     reward-eligibility
 *   3 奖励标准（standard / extraParts，含每档奖励值；指标引用 scheme.measures） reward-standard
 *   4 限制与调整（controls）                                                    reward-control
 *   5 分期兑现与计入设置（installments / flags / tax 覆盖）                     reward-release
 *
 * 原则：同一事实只存一处，其他位置引用其 id。九维视图由系统从本结构派生，不单独填写。
 * 派生而不存储：奖励形式（由各档奖励值类型派生）、兑现频次（由计算周期与分期兑现派生）、
 *              奖励项期间基准类型（由所引用指标的 D04-27 派生），见 utils/labels.ts。
 */

export type ID = string;

/* ------------------------------------------------------------------ */
/* 通用                                                                 */
/* ------------------------------------------------------------------ */

/** 数据可得性：配置能否落到源数据。由源数据接入工作决定，前端只展示（页面文案见 utils/labels.ts DATA_STATUS） */
export type DataStatus =
  | 'mapped' //   可自动取数
  | 'pending' //  取数准备中：口径已定义，接入未完成
  | 'gap' //      暂无数据源：源系统暂无该数据（如营业部层级、质检通过时间）
  | 'import'; //  需导入数据：本就不在源系统（凭证、评选结果、报送名单等），兑现前导入

/** 一个数值参数：可以全辖统一，也可以分机构设值（目标、名额、费用标准常见） */
export type ParamValue =
  | { kind: 'single'; value: number | null }
  | { kind: 'byOrg'; rows: { orgId: ID; value: number | null; mode?: 'default' }[]; defaultValue?: number | null };

/** 待确认事项：方案信息缺失、口径未定、源数据缺失、业务待决，挂在具体字段上 */
export interface PendingNote {
  id: ID;
  /** 挂在哪个字段，如 'measures.FYP'、'rewards.r1.standard' */
  path: string;
  text: string;
  kind: 'source' | 'definition' | 'data' | 'business'; // 信息缺失 / 口径待定 / 数据缺口 / 业务待决
  resolved?: boolean;
}

/* ------------------------------------------------------------------ */
/* 方案                                                                 */
/* ------------------------------------------------------------------ */

export type SchemeStatus =
  | 'draft' //       草稿（暂存不占预算）
  | 'reviewing' //   审批中（提交即占预算）
  | 'approved' //    已立项
  | 'running' //     执行中
  | 'settling' //    兑现中（部分兑现）
  | 'terminated' //  已终止
  | 'settled' //     已兑现
  | 'evaluated' //   已评价
  | 'archived'; //   归档

/** 主渠道（V3.1 D01-05）；正式渠道字典待客户提供 */
export type Channel = '个险' | '团险' | '银代' | '收展' | '经代' | '财富' | '通用';
export interface ChannelRouting { businessLine: string; confirmation?: string }
/** 组织层级（字典与标注见 utils/labels.ts ORG_LEVELS；“服务部”页面名称以客户机构层级码表为准） */
export type OrgLevel = '总公司' | '分公司' | '中支' | '支公司' | '服务部' | '营业区' | '营业部' | '营业组' | '直辖组';

export interface Scheme {
  id: ID;
  code: string; //            系统生成：对象码-承接码-子类码-机构码-流水
  status: SchemeStatus;
  version: number;
  updatedAt: string;
  updatedBy: string;

  basic: SchemeBasic; //               D01
  participants: Participants; //       D02 对象码 + 方案级 D05
  /** 同一草稿回切对象时恢复的统计范围及其尚未使用的指标取值。 */
  savedObjectScopes?: {
    draftId: ID;
    byObject: Partial<Record<Participants['objectType'], StatScope[]>>;
    measuresByObject?: Partial<Record<Participants['objectType'], Measure[]>>;
  };
  /** 指标口径：本方案用到的全部指标引用（D03 + D04），奖励项、参与条件、方案目标均按 id 引用 */
  measures: Measure[];
  rewards: RewardItem[]; //            D02 粒度 + 奖励项级 D05 + D06–D08
  /** 当前草稿中，各奖励项暂未启用的其他奖励标准。 */
  rewardStandardDrafts?: Record<ID, RewardStandardDrafts>;
  /** 切到一次性计算后暂存的逐期设置。 */
  rewardPeriodicDrafts?: Record<ID, PeriodicSpec>;
  /** 奖励项当前未使用的逐期切分方式。 */
  rewardPeriodModeDrafts?: Record<ID, PeriodicSpec['periods']>;
  /** 同一草稿中暂未使用的系数设置，按奖励项和控制项保留。 */
  rewardCoefficientDrafts?: Record<ID, Record<ID, CoefficientDraft>>;
  /** 同一草稿中暂未启用的分期兑现安排，按奖励项保留。 */
  rewardInstallmentDrafts?: Record<ID, InstallmentPlan>;
  settlement: Settlement; //           D06 兑现 + D09
  /** 同一草稿从报销制切回其他方式时恢复的兑现通道。 */
  savedSettlementChannels?: { draftId: ID; channels: Settlement['channels'] };

  /** 发文信息（方案的正式发文与附件，不作为层级） */
  source?: { title: string; docNo?: string; issueDate?: string; attachments: { name: string }[] };
  pending: PendingNote[];
  /**
   * 复制或沿用时待核对的日期、参数、奖励项及名单（键见 copyDateKey 和 copiedListKey）。
   * 确认后移除对应键。统计范围或参与名单暂未启用时，保留该键，启用后参与检查。
   */
  copyReview?: string[];
  /** 复制带入的名单及其已确认的适用范围，用于后续编辑时重新核对。 */
  copiedListConfirmations?: Record<string, string>;
  /** 来源归属及经办已确认的目标归属，供跨渠道或跨机构复制后核对。 */
  copyScope?: {
    source: Pick<SchemeBasic, 'orgId' | 'channel'>;
    mode?: 'shared' | 'copy';
    confirmed?: Partial<Record<'budget' | 'audience', string>>;
  };
  /** 方案变更：由已立项版本“发起方案变更”生成的变更草稿（变更原因随变更审批提交；原版本在变更审批通过前继续有效） */
  change?: { fromId: ID; fromVersion: number; reason: string; createdAt: string };
  /** 提交说明：存在“提交时需说明”项时必须填写，随方案送审 */
  submitNote?: string;
  /** 历史数据试算的登记：所选历史业绩区间与试算时的规则版本（一屏版 · 费用投入） */
  trialBasis?: { start: string; end: string; at: string; ruleKey: string;
    /** 试算调整：本方案的取值在历史期间对应什么（如产品曾用名）；只影响试算，不改方案规则 */
    adjustments?: { id: ID; field: string; current: string; history: string }[] };
  submitNoteCheckKey?: string;
  submittedAt?: string;
  /** 业绩认定时间（方案级，对全部业绩类指标取值生效） */
  /**
   * 保单范围（全方案默认）：哪些保单计入，保单属性（产品、险种、险种类型、主附险、保障期限、缴费年期、新单/续期/复效）。
   * 由系统展开为各业绩类指标的取值限定（fixed: 'prod'，utils/fixedRules.ts applyProduct）；个别指标可在引用处单独设置（Measure.ownProduct）。
   */
  productScope?: Condition[];
  /** 方案级折算（本方案特别规定）：写入各适用指标的 conversions，fixed 为 'scheme' */
  productConversions?: SchemeConversion[];
  /** 方案级去重（本方案特别规定）：写入各适用指标的 dedupeRule，按谁去重、保留哪条 */
  productDedupes?: SchemeDedupe[];
  /**
   * 统计期间（方案公共配置）：除默认的方案期间外登记的其他统计期间（指定期间、相对个人事件、多个期间）。
   * 奖励项、指标从中选用；选用后仍以 PeriodSpec 存于 reward.period / measure.period，修改登记项时同步。
   */
  statPeriods?: { id: ID; spec: PeriodSpec }[];
  policy?: PolicyRule;
  /**
   * 主方案通用规则的继承状态（utils/masterRules.ts）：草稿随主方案同步，提交立项后停在当时的规则版本。
   * 继承来的内容直接写在本方案对应字段上（条件、追回行带 master 标记），计算、检查、方案说明按本方案字段处理。
   */
  masterRules?: {
    masterId: ID;
    /** 最近一次同步的主方案规则版本 */
    version: number;
    /** “默认沿用”的规则在本方案调整：规则键 → 原因与主方案原规定 */
    overrides: Record<string, { reason: string; at: string; by: string; from: string }>;
    independentChannels?: true;
    defaults?: { crossPolicy?: 'allBoth'; overflow?: CapOverflow };
    /** 因奖励对象类型不适用的规则键 */
    na?: string[];
    /** 随参加门槛带入的指标取值（规则取消且无其他引用时移除） */
    measures?: ID[];
    /** 带入子方案关系前本方案的“与同期其他方案的关系” */
    crossPrev?: Settlement['crossSchemePolicy'];
  };
}

/**
 * 业绩认定时间：业绩按哪个日期归属统计期间、客户签收与回单录入截止。哪些保单算数、如何折算属于指标口径，在指标中心定义。
 * 在基本信息“时间安排”中设置一次，
 * 由系统展开为各业绩类指标的时间筛选（带 fixed 标记，utils/fixedRules.ts applyPolicy）。旧数据中的保单剔除项、折算规则读取时并入指标口径。
 */
export interface PolicyRule {
  /** 业绩归属日期：按哪个日期判断保单落在统计期间内 */
  basis: '预收日' | '承保日' | '生效日' | '交易日' | '节点日' | null;
  /** 在指定窗口内，另一个保单日期也可作为归属依据；同单在同一统计期间计一次。 */
  additionalDateWindow?: { start: string | null; end: string | null; basis: Exclude<PolicyRule['basis'], null> };
  /** 以方案结束后第 N 个公司工作日核对犹豫期是否届满。 */
  coolingCutoff?: { days: number | null; audience: 'all' | 'person' | 'org'; inheritedEnd?: string };
  /** 客户签收截止：引用时间安排中的节点（basic.milestones 的 id） */
  signNode?: string | null;
  /** 回单录入截止：引用时间安排中的节点 */
  receiptNode?: string | null;
  /** 旧数据：客户签收、回单录入截止日期（读取时迁移为节点引用） */
  signBy?: string | null;
  receiptBy?: string | null;
  /** 其他日期的截止要求（如回访成功、质检通过须在统计月次月某日前）：日期字段取自指标库，截止时间以节点保存；客户签收、回单录入沿用上面两个字段 */
  deadlines?: { dimensionId: string; nodeId: string }[];
  /** 其他日期要求（如承保日期、客户回单日期须在某一区间内）：全方案一份，展开为各业绩类指标的 fixed 'time' 条件 */
  dates?: Condition[];
  /** 须回访成功 */
  visitOk?: boolean;
  /** 剔除项 */
  excludeCooling?: boolean; //   犹豫期撤单
  excludeMonthSurrender?: boolean; // 当月退保
  excludeSplit?: boolean; //     拆单件
  excludeSelf?: boolean; //      自保件
  excludeMutual?: boolean; //    互保件
  /** 用户添加的其他保单筛选项 */
  extra?: Condition[];
  /** 险种折算规则：险种范围按比例计入适用指标 */
  conversions?: PolicyConversion[];
  /** 旧数据：健康险主险计入比例（读取时迁移为一行折算规则） */
  healthPct?: number | null;
}

export interface PolicyConversion {
  id: ID;
  /** 险种范围：险种类别或险种代码 */
  scope: string[];
  /** 计入比例（%） */
  pct: number | null;
  /** 适用指标 */
  applyTo: ('保费' | 'FYC')[];
}

/** 时间安排中的节点：区间、截止日、按统计月滚动 */
export interface Milestone {
  id: ID;
  name: string;
  start?: string | null;
  end?: string | null;
  /** 节点类型；不设时按起止日期判断（有起止为区间，仅止日为截止日） */
  kind?: 'range' | 'deadline' | 'monthly';
  /** 按统计月滚动：统计月后第 monthOffset 个月的第 day 日（如次月5日：monthOffset=1, day=5） */
  rule?: { kind: 'monthly'; monthOffset: number; day: number };
  /** 随方案期间变化的区间：lastYear 上年同期（方案期间前移一年）/ ytd 本年累计（当年 1 月 1 日至方案结束日） */
  follow?: 'lastYear' | 'ytd';
  /** 兼容旧草稿的发布日期登记数据。 */
  announcement?: { enabled: boolean; source: string };
}

/** 报备状态（V3.1 D01-16） */
export type FilingStatus = '未报备' | '已报备' | '免报备';

export interface SchemeBasic {
  name: string;
  category: 'BD' | 'ZD' | 'JG' | 'KH'; //  大类
  subCategory: string; //                   子类码，如 BD-01
  channel: Channel;
  channelRouting?: ChannelRouting;
  initiatorLevel: '总公司' | '分公司' | '中支' | '支公司'; // 由制定机构派生
  orgId: ID; //                              制定机构（D01-06）
  undertake: '01' | '02'; //                 存储码：01 直接推动型 / 02 总分联动型（页面不显示编码）
  /** 上级发文（D01-15）：名称、文号必填；发文日期、附件序号选填；本地转化政策编号（D01-16） */
  parentDoc?: { title: string; docNo?: string; issueDate?: string | null; attachmentNo?: string; localPolicyNo?: string };
  /** 报备（D01-16）：适用范围待客户确认（全部方案或仅总分联动型），页面对全部方案显示 */
  filing?: { status: FilingStatus | null; date?: string | null };
  periodStart: string | null;
  periodEnd: string | null;
  /** 方案期间之外的业务时间节点（预录、回执签收、出犹豫期等），供统计期间与兑现窗口引用 */
  milestones: Milestone[];
  /** 预算科目：按子类带出默认值，可修改 */
  budgetSubject: string | null;
  /** 当前科目仍跟随方案子类的推荐值。未标记的历史记录保留其已登记科目。 */
  budgetSubjectFollowsCategory?: boolean;
  /** 预算金额（元，D01-11 预算总额）；勾选“不设预算上限”时按 0 存储 */
  budgetAmount: number | null;
  /** 随主方案同步的共享预算快照；提交立项按实际申报额预占。 */
  sharedBudget?: { id: ID; name: string; amount: number; masterId: ID };
  /** 不设预算上限：勾选时须填写原因（是否允许不设上限待客户确认） */
  budgetUnlimited?: boolean;
  /** 草稿切回有上限时恢复的原金额，不参与预算计算。 */
  savedBudgetAmount?: number | null;
  budgetUnlimitedReason?: string;
  /** 预算出资拆分（总公司投入/分公司投入），可选 */
  budgetSplit?: { source: '总公司' | '分公司' | '中支'; amount: number | null }[];
  targets: SchemeTarget[]; //                方案目标（D01-17，可由奖励项引用目标达成率）
  parentObjective?: { masterId: ID; lines: string[] };
  qualitativeTarget?: { objective: string; evidence: string };
  /** 本方案不设方案目标（须填写原因；暂只对基础管理类、客户活动类开放，待客户确认） */
  noTarget?: boolean;
  noTargetReason?: string;
  orgBasis: 'latest' | 'history' | 'both'; //组织归属口径
  /** 方案备注（D01-14，选填） */
  note?: string;
}

/**
 * 方案目标：引用本方案指标（scheme.measures）+ 目标值。
 * 与参与条件、奖励项使用同一份指标清单，不再单独定义口径；目标按方案范围（可分机构下达）汇总，统计时间为方案期间。
 */
export interface SchemeTarget {
  id: ID;
  label: string;
  /** 引用的指标（scheme.measures 中的 id）；新建未选时为空串 */
  measureId: ID;
  value: ParamValue; //                      可分机构下达，如“转正 79 人：武汉 16、襄阳 9…”
  unit: string;
  /** 目标来源说明（如“年计划×25%”“分公司上报目标”），纯文字 */
  basisNote?: string;
  /** 对象为人员时，按所属哪一级机构取目标达成率；不设 = 目标下达的那一级 */
  personLevel?: OrgLevel;
}

/** 方案目标派生的量：rate 目标达成率（实际 ÷ 目标，%）/ excess 超额达成值（max(0, 实际 − 目标)） */
export type TargetPart = 'rate' | 'excess';

/** 指标在方案中的用途：决定指标抽屉里需要回答哪些问题、默认值是什么 */
export type MeasureUse =
  | { kind: 'target' }
  | { kind: 'eligibility' }
  | { kind: 'reward'; rewardId: ID; label?: string; requiredUnit?: string; previousUnit?: string; settlementMonth?: boolean; installmentCondition?: boolean };

/**
 * 归集关系：被统计的业务与对象之间的关系（“算谁的业务”）。
 *   self 本人（对象为机构时即本机构）/ directGroup 直辖组 / team 所辖团队 / bredTeam 育成团队
 *   directRecruit 直接增员 / allRecruit 直接及间接增员 / outlet 负责网点 / eventOutlet 本场活动归属的网点 / subOrg 所辖机构
 *   ownTeam 所在团队 / ownOrg 所在机构（向上关系：对象是个人或下级机构，条件看其所在团队、所属上级机构）
 */
export type ScopeRelation = 'self' | 'directGroup' | 'team' | 'bredTeam' | 'directRecruit' | 'allRecruit' | 'outlet' | 'eventOutlet' | 'subOrg' | 'ownTeam' | 'ownOrg' | 'subTeam' | 'subOutlet' | 'system';

/** 统计范围：在“对象与范围”页登记，指标引用按 id 选用；'self' 为默认范围，始终存在 */
export interface StatScope {
  id: ID;
  relation: ScopeRelation;
  /** 所在团队、所在机构的层级（如 所在营业组、所在中支）；不设为直接上级 */
  level?: OrgLevel | '网点';
  /** 机构对象按下辖名单限定统计范围时，在兑现前提供机构及归属关系 */
  memberListName?: string;
  /** 兼容旧草稿的归属登记数据。 */
  attribution?: { at: string; listName: string };
  /** 人员类团队范围是否排除奖励对象本人。未填写则沿用该归集关系的定义。 */
  excludeSelf?: boolean;
  /** 成员范围（统计对象为团队或机构时）：不设 = 全体成员；leader = 主管本人；exceptLeader = 不含主管本人。旧数据 excludeSelf=true 读作 exceptLeader */
  member?: 'leader' | 'exceptLeader';
  /** 被统计对象条件：只统计范围内满足条件者（如 首次签约新人、在职人员）；可引用业绩指标（只合计达标者） */
  members?: Condition[];
}

type ReportedPopulation = {
  mode: 'list';
  listName: string;
  dataStatus: DataStatus;
  exampleMembers?: { code: string; name: string; position: string }[];
};

/** 方案对象：给谁算奖（对象即领取人）、统计谁的业务、方案级参与条件 */
export interface Participants {
  /** 对象类型：人员（营销员、主管等，按职级区分）/ 机构（含团队） */
  objectType: 'person' | 'org';
  /** 对象为机构时的层级（中支、营业部、营业组…） */
  orgLevel?: OrgLevel;
  /** 同一草稿回切机构时恢复的设置，仅在机构作为奖励对象时应用。 */
  savedOrgSettings?: { draftId: ID; level?: OrgLevel; redistribution?: string };
  /** 统计范围（归集关系）：默认只有“本人 / 本机构”一行 */
  scopes: StatScope[];
  /** 适用机构范围（为空=发起机构全辖） */
  orgScope: ID[];
  /** 人员来源：按条件筛选，或使用报送名单（如“50万P冲锋队，以机构报送签字为准”） */
  population: { mode: 'rule'; savedList?: ReportedPopulation } | ReportedPopulation;
  /** 方案级参与条件：对本方案所有奖励项生效（奖励项可附加条件） */
  eligibility: ConditionGroup;
}

/* ------------------------------------------------------------------ */
/* 条件（资格、保单口径、档位前置、系数触发……统一用这一套）           */
/* ------------------------------------------------------------------ */

/** 条件左侧引用的字段：方案指标引用，或标准库条件字段（D04/D05） */
export type FieldRef =
  | { kind: 'measure'; measureId: ID } //          方案级指标引用（scheme.measures）
  | { kind: 'dimension'; dimensionId: ID } //      维度库字段，如 代理人入司日期、险种代码、交费期间
  | { kind: 'reward'; rewardId: ID; schemeId?: ID } // 引用另一奖励项的结果（阶段结转、已发扣除）
  | { kind: 'period'; stat: PeriodStat } //          逐期指标（仅“逐期计算”的奖励项可用）
  | { kind: 'target'; targetId: ID; part: TargetPart }; // 方案目标派生的目标达成率、超额达成值（对象为人员时取所属机构）

/**
 * 逐期指标（V3.1 D07-10 分期享受、D05-23 连续达标期数）
 *  periodIndex     本期是第几期（第 1 个考核月 = 1）
 *  achieveSeq      本期是第几次达成（本期未达成 = 0）
 *  consecutive     截至本期连续达成期数
 *  achievedBefore  截至上期累计达成次数
 *  firstAchieved   首期是否达成
 * “达成”由奖励项 periodic.achievement 定义。
 */
export type PeriodStat = 'periodIndex' | 'achieveSeq' | 'consecutive' | 'achievedBefore' | 'firstAchieved';

export type Operator =
  | 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte'
  | 'between' //   区间（含开闭）
  | 'in' | 'notIn'
  | 'contains' | 'notContains'
  | 'isTrue' | 'isFalse';

export interface Condition {
  id: ID;
  field: FieldRef;
  op: Operator;
  /** 值：数字/文本/日期/多选数组/区间；也可以是参数（分机构） */
  value?: unknown;
  /** 条件右端取基本信息中对应的方案目标，目标值随机构解析。 */
  targetId?: ID;
  /** 区间开闭 */
  bounds?: '[]' | '[)' | '(]' | '()';
  note?: string;
  /**
   * 系统标记：人员条件固定区域生成的条件；方案时间安排展开到指标的认定时间（basis / signBy / receiptBy）；
   * 'scope' 统计范围内的人员筛选、'time' 本处取值的时间限定（均属于取值方式，不属于指标口径）
   */
  fixed?: string;
  /** 由主方案通用规则带入：规则键（utils/masterRules.ts） */
  master?: string;
}

export interface ConditionGroup {
  id: ID;
  /** 同一关联人员须满足本组内的条件，再按符合条件的人数判断。 */
  people?: { source: string; match: 'any' | 'all' | 'atLeast'; minimum?: number };
  logic: 'and' | 'or';
  items: (Condition | ConditionGroup)[];
  /** 组名，便于业务阅读，如“豁免：12/1 起签约新人” */
  label?: string;
  /** 由固定区域生成的条件组 */
  fixed?: string;
  /** 由主方案通用规则带入：规则键 */
  master?: string;
  /**
   * 不满足时的效果（只在资格区块的顶层组上使用）：
   *   block      不满足则本项不发
   *   precondition 兑现前再校验（如兑现时未解约）
   *   coefficient 不满足则按系数打折（系数在 controls 里设置）
   * 2026-11-22 起界面不再设置本字段：资格条件不满足一律不发；兑现时离职/解约在 settlement.clawbacks 统一设置，
   * 打折在 controls 的系数中设置。字段保留只为兼容旧数据，检查规则会提示改正。
   */
  effect?: 'block' | 'precondition' | 'coefficient';
}

export const isGroup = (x: Condition | ConditionGroup): x is ConditionGroup =>
  (x as ConditionGroup).items !== undefined;

/* ------------------------------------------------------------------ */
/* 期间                                                                 */
/* ------------------------------------------------------------------ */

export interface PeriodSegment {
  label: string;
  anchorDayFrom: number | null;
  anchorDayTo: number | null;
  endOffsetMonths: number | null;
}

export type PeriodSpec = (
  | { mode: 'scheme' } //                                    跟随方案期
  | { mode: 'milestone'; milestoneId: ID } //                跟随某个业务节点（如“承保时间”）
  | { mode: 'fixed'; start: string | null; end: string | null }
  | {
      mode: 'relative'; //                                   相对某个事件，如“自签约日起首个考核月”
      anchorDimensionId: ID; //                              锚点：代理人签约日期 / 转正日期 …
      rule: string; //                                       规则说明（结构化见 offset）
      offset?: { from: number; to: number; unit: 'day' | 'month' | 'quarter' };
      /** 分段：1-15 日签约统计至当月末；16 日后签约统计至次月末 */
      segments?: PeriodSegment[];
    }
  | { mode: 'multi'; periods: { id: ID; label: string; start: string | null; end: string | null }[] } // 多期（连续达成、阶段）
) & {
  /** 选用的登记期间。旧数据可能无此字段，null 表示保留独立期间。 */
  registryId?: ID | null;
};

/**
 * 期间基准类型（D04-27）：按哪个日期判断落在统计期间内。只在指标上设置（指标附加筛选 D04-27），奖励项只读汇总。
 * 承保日 / 预收日 / 交易日 / 节点日 为标准枚举；签约日 / 事件日 为建议新增取值（见 utils/labels.ts PERIOD_BASIS）。
 * 回执签收、回单完成不是期间基准，用 D04 日期类附加筛选或业务时间节点表达。
 */
export type PeriodBasis = '承保日' | '预收日' | '生效日' | '交易日' | '节点日' | '签约日' | '事件日';

/* ------------------------------------------------------------------ */
/* 奖励项                                                               */
/* ------------------------------------------------------------------ */

export type RecordStep =
  | { id: ID; kind: 'dedupe'; key: string; scope?: 'all' | 'perObject'; orderBy: string; keep?: 'first' | 'last'; tieBreak: string }
  | { id: ID; kind: 'countGroup'; groupKey: string; distinctKey: string; leaderPolicy?: 'include' | 'exclude'; min: number | null; qualifyingMeasure?: Extract<FieldRef, { kind: 'measure' }> }
  | { id: ID; kind: 'exclude'; key: string; listName: string };

export type GroupCompare = '>' | '≥' | '=' | '≤' | '<';
export interface GroupCriterion {
  id: ID;
  level: 'group' | 'people';
  field: Extract<FieldRef, { kind: 'measure' }>;
  op: GroupCompare;
  value: number | null;
  peopleOp?: GroupCompare;
  peopleValue?: number | null;
}
export interface GroupInclusion {
  target: Extract<FieldRef, { kind: 'measure' }>;
  logic: 'and' | 'or';
  groupKey: 'directGroupId';
  leaderPolicy?: 'include' | 'exclude';
  rows: GroupCriterion[];
}

export interface RecordProcessingSpec {
  /** 计入条件移至指标后，保留原始来源及核定清单。 */
  detailsOnly?: boolean;
  /** 采用人工清单核定；历史方案按已登记的清单名称识别。 */
  useResultList?: boolean;
  measureId?: ID;
  sourceName: string;
  listName: string;
  steps: RecordStep[];
}

export interface RewardItem {
  /** 分项金额额度（一屏版“费用投入”录入）：本奖励项应发合计的上限及超出时的处理 */
  budgetLimit?: { amount: number | null; overflow: 'truncate' | 'prorate' | null; orderBasis?: string };
  id: ID;
  name: string;

  /** 1 统计期间（指标引用未单独设置期间时使用）；期间基准类型不在奖励项存储，由所引用指标派生 */
  period: PeriodSpec;
  /** 计奖单位：单位独立判断、计奖；未指定的历史方案按原分档依据识别。unit = 逐个下辖团队或网点（规范 5.3） */
  calculationGrain?: 'object' | 'policy' | 'event' | 'subOrg' | 'unit';
  /** 逐个下辖机构、逐个下辖团队或网点计奖时，从方案已登记的统计范围选择。 */
  calculationScopeId?: ID;

  /** 2 本项条件（方案级参与条件自动生效，不在此重复存储） */
  eligibility: ConditionGroup[];
  /** 按本批兑现所属月份取值的条件，立项时不指定月份。 */
  settlementMonthEligibility?: ConditionGroup;

  /** 统一比例的取值来源，引用本项中的系数表。 */
  rateSource?: { tableId: ID; mode: 'direct' | 'multiply' };
  /** 3 奖励标准（含每档奖励值） */
  standard: Standard;
  /** 本奖励项引用指标的明细核对说明，处理顺序按 steps 登记。 */
  recordProcessing?: RecordProcessingSpec;
  groupInclusions?: GroupInclusion[];
  /**
   * 逐期计算（不设 = 一次性计算）：把整条计算链在每一期分别执行一次，每期独立判断、独立计奖。
   * 用于：分期享受、连续达成、第 N 次达成、跨期资格（如“7–8 月均未达成则不再享受”）。
   */
  periodic?: PeriodicSpec;
  /** 人员计奖后，按所选所属机构归集并向机构兑现。停用时保留已选口径。 */
  organizationPayout?: { enabled: boolean; scopeId?: ID; period?: 'scheme' | 'calculationPeriod' };
  /** 5 分期兑现（可选）：每期（或一次性）应发金额按期次比例分批释放，后批可附条件；各期比例合计 100% */
  installments?: {
    id: ID; label: string; pct: number; when: string; condition?: ConditionGroup;
    /** 从已登记时间节点中选用时保留关联；手工填写的安排沿用 when。 */
    whenNodeId?: ID;
    /** 在本期核对触发条件，并关联需追回已兑金额的前序期次。 */
    recovery?: { previousIds: ID[]; condition?: ConditionGroup };
  }[];
  /** 先预兑后核定的两阶段安排。首期按独立依据预兑，终核时核对实际已兑。 */
  installmentBalance?: { advanceBasis: string; difference: 'deduct' | 'review' };
  /** 分期按分取整后的尾差归末期；未设置时保留待核对。 */
  installmentRemainder?: 'last';
  /** 由多个部分相加时（如 鑫人力×200 + 三优组×500），每部分各自一个 Standard */
  extraParts?: { id: ID; label: string; standard: Standard }[];

  /** 4 限制与调整，同一作用阶段内按数组顺序执行。 */
  controls: Control[];

  /** 推动方式：已停用（无标准来源），字段仅为兼容旧数据保留，页面不显示 */
  detectedMode?: string;
  /** 5 兑现结果计入（V3.1 D06-32）：默认均不计提、不计入 */
  flags: { basicLawBenefit: boolean; promotionAssessment: boolean; achievementRate: boolean; costBase: boolean };
  /** 5 计税方式覆盖：不设则沿用方案级默认值 settlement.tax（是否允许覆盖待 09 Q5 确认） */
  tax?: TaxMode;
}

export type InstallmentPlan = Pick<RewardItem, 'installments' | 'installmentRemainder' | 'installmentBalance'>;

export interface PeriodicSpec {
  /** 期间切分 */
  periods:
    | { mode: 'calendar'; unit: 'month' | 'quarter' } //                     方案期内按自然月/季度切分
    | {
        mode: 'relative'; //                                                  自个人事件起第 1～N 个考核期
        anchorDimensionId: ID; //                                             锚点，如 D05-03 代理人入司时间
        count: number;
        unit: 'month';
        /** 首期按锚点日分段（如 1–15 日签约首月统计至当月末，16 日后统计至次月末） */
        firstSegments?: PeriodSegment[];
      };
  /** 本期“达成”的定义：逐期指标（第几次达成、连续期数、累计次数）据此计算 */
  achievement?: ConditionGroup;
  /** 停止享受条件：某期满足后，本期及以后各期不再计奖（如 第 3 期起 且 截至上期累计达成 = 0） */
  stopWhen?: ConditionGroup;
}

export interface IndicatorConversion {
  condition: Condition[];
  factor: number;
  label: string;
}

export interface IndicatorGate {
  /** 常用指标锁定选用时的口径，自定义指标锁定已发布版本。历史基础指标只存 indicatorId。 */
  reference?: { kind: 'common' | 'custom'; name: string; unit: string; result?: 'bool' | 'num'; version?: number; commonDef?: IndicatorDef };
  /** 先按保单属性折算该判定指标，再与门槛比较。 */
  conversions?: IndicatorConversion[];
  indicatorId: ID;
  op: '≥' | '>' | '=' | '<' | '≤' | '≠';
  value: number | null;
}

/**
 * 指标来源：只能是标准库已登记的指标本体（含“建议新增”待确认指标）
 *  - slices  指标维度取值：只能从该指标适用的指标维度及其枚举值中选；可多选的维度以“、”连接
 *  - params  指标参数：指标定义中参数化的部分（如 绩优人力 的 FYC 阈值、达标人力 的判定指标与阈值）
 * 数据是否来自源系统或外部导入，由指标/字段的数据状态体现，不作为另一种来源。
 */
export interface MeasureSource {
  /** 逐个统计对象比较实际指标值，全部满足才计入。 */
  entryGates?: IndicatorGate[];
  indicatorId: ID;
  slices: Record<string, string>;
  params?: Record<string, number | string | null>;
  /** 复合指标的计算公式（indicatorId 为 COMPOSITE 时）：指标以 [名称] 引用，见 utils/compositeFormula.ts */
  formula?: string;
  /** 公式所引用指标：名称 → 基础指标或自定义指标 id */
  formulaRefs?: Record<string, string>;
  /** 自定义组成项的锁定版本，键与公式别名一致；历史记录可能未登记。 */
  formulaRefVersions?: Record<string, number>;
  /** 常用组成项按选用时的本体、筛选、参数或公式保存。 */
  formulaCommonDefs?: Record<string, IndicatorDef>;
  formulaResult?: 'num' | 'bool';
  /** 取自指标库的常用指标（02 常用指标库）：名称沿用常用指标名，预设维度取值写入 slices、默认门槛写入 params，均可在方案中调整 */
  common?: { id: ID; name: string };
  groupScope?: { groupKey: 'directGroupId'; leaderPolicy?: 'include' | 'exclude' };
  /**
   * 达标统计（构建方式之一）：以本口径（source 其余部分、filters、折算、去重）为基础指标，按门槛判断达标后计数。
   * 有此字段时，本指标的取值是“达标次数”或“达标人数（个数）”，计量单位为 次 / 人 / 个。见 utils/achieveCount.ts。
   */
  countOf?: CountOf;
}

/**
 * 达标统计的设置
 *  base      基础指标（选用时的名称与来源，口径内容已写入所在 source/filters）
 *  kind      periods 达标次数（按月/季逐期判断，统计达标期数）/ objects 达标人数（逐个对象判断，统计达标的人数或个数）
 *  unit      达标次数的每期长度
 *  streak    达标次数：连续达标 / 累计达标
 *  objectUnit 达标人数：计数单位（人、营业部、网点、机构…）
 */
export interface CountOf {
  base: { kind: 'base' | 'custom' | 'common'; id: ID; name: string; unit: string; version?: number };
  op: '≥' | '>' | '=' | '<' | '≤';
  value: number | null;
  kind: 'periods' | 'objects';
  unit?: 'month' | 'quarter';
  streak?: 'consecutive' | 'cumulative';
  objectUnit?: string;
}

/**
 * 指标引用（方案级登记，D03 + D04）：标准库指标 + 本方案取值（附加筛选、期间、统计范围、汇总）。
 * 名称由系统按“口径全名 + 本方案取值”生成，不可编辑（utils/describe.ts measureName）。
 */
export interface Measure {
  id: ID;
  source: MeasureSource;
  /** 附加筛选（D04 保单范围、D05 人员范围…）；多条件为“全部满足” */
  filters: Condition[];
  /** 不设则按引用该指标的奖励项统计期间 */
  period?: PeriodSpec;
  /** 统计范围：引用“对象与范围”页登记的统计范围（participants.scopes 的 id）；'self' = 对象本人 / 本机构 */
  scopeId: ID;
  /** 统计方式：不设 = 合计；each = 按每个下辖单位分别统计；count = 达标单位个数（op、value 为达标条件） */
  statMode?: { kind: 'each' } | { kind: 'count'; op: '≥' | '>' | '=' | '<' | '≤'; value: number | null } | AchieveCountMode;
  /** 统计方式（统计期间内如何汇总）：不设 = 按指标性质取默认（流量类累计、存量类期末）；比率类、达标统计类不适用 */
  periodAgg?: 'sum' | 'end' | 'monthAvg';
  /** 保单范围在本处单独设置（不跟随方案的保单范围）；取值存于 filters 中 fixed 为 'prod' 的条件，空 = 不限 */
  ownProduct?: boolean;
  /** 日期要求本处单独设置（不随方案的业绩认定）；取值存于 filters 中 fixed 为 'time' 的条件，空 = 不限 */
  ownTime?: boolean;
  /** 汇总方式 */
  aggregate: 'sum' | 'count' | 'countDistinct' | 'max' | 'avg' | 'ratio' | 'consecutive' | 'times';
  /** 去重口径，如“同一客户只计 1 次”“同投保人/被保人多件只取最高 1 件”；有 dedupeRule 时由规则生成 */
  dedupe?: string;
  /** 结构化去重规则：按谁去重、范围、保留哪条 */
  dedupeRule?: DedupeRule;
  /** 方案级去重（“条件限制 · 保单约束”登记）展开到本指标：仅在指标自身未设去重时生效，由 applyDedupes 写入 */
  schemeDedupe?: { rule: DedupeRule };
  /** 折算，如“健康险 FYC 按 70% 计入” */
  conversions?: { condition: Condition[]; factor: number; label: string; fixed?: string }[];
  /** 业绩认定口径：inherit 沿用方案业绩认定口径（scheme.policy）/ own 单独设置；不设视为单独设置 */
  basis?: 'inherit' | 'own';
  unitLabel: string; //                     元 / 人 / 件 / 场 / % / 天
  dataStatus: DataStatus;
  /**
   * 引用的自定义指标（指标中心）：引用时锁定版本，口径内容（指标、切片、参数、筛选项、折算、去重）随引用写入本指标，
   * 指标中心此后的修改不影响已引用的方案；草稿方案可在引用指标汇总页更新到新版本。不设 = 直接引用基础指标。
   */
  ref?: { id: ID; version: number; name: string };
  /** 达标次数类指标（source.countOf.kind 为 periods）的起算月份 YYYY-MM，可早于方案期间；不设 = 方案期间起点 */
  countFrom?: string | null;
}

/**
 * 统计方式“达标次数”（旧写法，仅回显与计算；新配置改用达标统计类指标，见 CountOf）：按月（或季）切分统计期间，逐期判断本指标是否达到门槛，统计达标的期数（单位：次）。
 *  mode  consecutive 连续达标（截至末期往前连续达标的期数）/ cumulative 累计达标
 *  from  起算月份 YYYY-MM，可早于方案期间；不设 = 方案期间起点
 * 奖励项逐期计算时截至当期，否则按整个统计期间统计。
 */
export interface AchieveCountMode {
  kind: 'achieveCount';
  unit: 'month' | 'quarter';
  op: '≥' | '>' | '=' | '<' | '≤';
  value: number | null;
  mode: 'consecutive' | 'cumulative';
  from?: string | null;
}

/* ------------------------------------------------------------------ */
/* 自定义指标（指标中心）                                               */
/* ------------------------------------------------------------------ */

/** 去重规则：按 key（同一客户、同一投保人…）去重，在 scope 范围内，保留 keep 指定的一条 */
export interface DedupeRule { key: string; scope: 'perObject' | 'all'; keep: 'first' | 'last' | 'max' }
/** 方案级折算：本方案特别规定的折算，对全部适用保单范围的业绩指标生效（登记在“对象与范围 · 保单范围”） */
export interface SchemeConversion { id: ID; condition: Condition[]; factor: number; label: string; /** 由主方案通用规则带入：规则键 */ master?: string; /** 适用指标：缺省＝全部业绩指标；给定则只对这些指标生效 */ measureIds?: ID[] }
/** 方案级去重：本方案特别规定的去重，对指定（缺省＝全部业绩）业绩指标写入 dedupeRule */
export interface SchemeDedupe { id: ID; rule: DedupeRule; /** 适用指标：缺省＝全部业绩指标 */ measureIds?: ID[]; /** 由主方案通用规则带入：规则键 */ master?: string }

/** 指标口径定义：什么算数。不含统计谁、统计哪段时间、达到多少（由方案在使用位置设置） */
export interface IndicatorDef {
  source: MeasureSource;
  /** 筛选项：保单属性、人员属性（针对业绩归属人）；不含日期类字段（时间由方案设置） */
  filters: Condition[];
  /** 折算：满足条件的保单按比例计入；条件为空的一条表示“其余按 X% 计入” */
  conversions?: IndicatorConversion[];
  dedupe?: string;
  dedupeRule?: DedupeRule;
  aggregate: Measure['aggregate'];
  unitLabel: string;
  dataStatus: DataStatus;
  /** 指标默认的统计范围与统计方式；不设 = 本人（本机构）、方案期间、合计。方案引用后按此取值，方案中仍可调整 */
  stat?: IndicatorStat;
}
export interface IndicatorStat { relation: ScopeRelation; level?: string; period?: 'lastYear' | 'ytd'; mode?: Measure['statMode'] }

/** 归属层级：我的（仅本人）/ 本机构（本机构及下级）/ 总部下发（全辖可引用、不可改） */
export type IndicatorLevel = 'mine' | 'org' | 'hq';
/** 状态：草稿 / 待复核（总部下发须复核）/ 启用 / 停用 */
export type IndicatorStatus = 'draft' | 'reviewing' | 'active' | 'disabled';

export interface CustomIndicator {
  id: ID;
  /** 指标编号，系统生成 */
  code: string;
  name: string;
  /** 口径说明（补充说明，选填；口径全文由系统按定义生成） */
  desc?: string;
  level: IndicatorLevel;
  /** 适用渠道：不填 = 不分渠道。属于适用范围，不参与口径查重 */
  channel?: string;
  /** 归属机构（分公司级或总公司） */
  orgId: ID;
  /** 创建人（用户 id） */
  owner: ID;
  status: IndicatorStatus;
  version: number;
  def: IndicatorDef;
  /** 指标参数中引用的其他自定义指标（如达标人力的判定指标）：参数键 → 自定义指标 id */
  paramRefs?: Record<string, ID>;
  /** 历史版本 */
  history: { version: number; name: string; def: IndicatorDef; time: string; by: string; note?: string }[];
  /** 复制来源 */
  copiedFrom?: { id: ID; name: string; version: number };
  reviewHistory?: { version: number; submittedBy: string; submittedAt: string; submitNote?: string; reviewedBy: string; reviewedAt: string; passed: boolean; comment?: string }[];
  /** 待复核的发布申请 */
  review?: { by: string; time: string; note?: string };
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  publishedAt?: string;
}

/* ------------------------------------------------------------------ */
/* 奖励标准                                                             */
/* ------------------------------------------------------------------ */

export type BaseStandard =
  | { mode: 'fixed'; output: Output } //                                       统一标准：满足资格即按同一标准给
  | {
      mode: 'tier'; //                                                          按数值分档
      keys: FieldRef[]; //                                                      分档依据（1~2 个；第二个可为文本维度，如银行）
      method: 'highest' | 'progressive' | 'everyStep'; //                       命中一档 / 分段累进 / 每满 N 循环
      step?: { size: number; startFrom?: number }; //                           everyStep 用
      rows: TierRow[];
    }
  | {
      mode: 'conditional'; //                                                   按条件分档：每档一组条件（如 1+1绩优 / 团队FYC≥1.2万 / 1+2绩优且团队FYC≥1.2万）
      pick: 'highest' | 'all'; //                                               多档同时满足：取最高 / 全部叠加
      rows: { id: ID; label: string; condition: ConditionGroup; output: Output }[];
    }
  | {
      mode: 'rank'; //                                                          按名次
      sortBy: FieldRef;
      order: 'desc' | 'asc';
      groupBy?: ID; //                                                          赛道：按哪个维度分组排名
      tieBreak: string; //                                                      并列处理（预置选项见 utils/labels.ts TIE_BREAKS，可自定义）
      rankSource?: 'metric' | 'verifiedList';
      verifiedRank?: {
        listName: string;
        orderRule: string;
        /** 逐个报送对象计奖时，使用清单上的对象标识，不依赖参与人员工号。 */
        reportUnit?: { enabled: boolean; identifier: string };
        /** 名次由清单提供，每个赛道分别使用同一套名次档位。 */
        tracks?: { enabled: boolean; field: string; names: string[] };
      };
      rows: RankRow[];
    }
  | { mode: 'list'; importName: string; outputByLevel: { level: string; output: Output }[] } // 按批准名单（人工评选、一事一议）
  | {
      mode: 'pool'; poolAmount: ParamValue; shareBy: FieldRef; maxSharePct?: number;
      shareCapRemainder?: PoolRemainder;
      amountCap?: { base: FieldRef; percent: number | null; remainder?: PoolRemainder };
      capOrder?: 'shareFirst' | 'amountFirst' | 'together' | 'review';
    };

export type PoolRemainder = 'redistribute' | 'hold' | 'review';

export type FormulaOp = 'add' | 'subtract' | 'multiply' | 'divide' | 'min' | 'max';

export type FormulaNode =
  | { kind: 'base' }
  | { kind: 'field'; ref: FieldRef }
  | { kind: 'number'; value: number | null; unit: string }
  | { kind: 'binary'; op: FormulaOp; left: FormulaNode; right: FormulaNode };

export interface FormulaStandard {
  mode: 'formula';
  tree?: FormulaNode;
  baseStandard?: BaseStandard;
  /** 旧版表达式仅供对照，结构化公式从 tree 生成。 */
  expression: string;
  note?: string;
}

export type Standard = BaseStandard | FormulaStandard;
export type RewardStandardDrafts = Partial<Record<Standard['mode'], Standard>>;

export interface Range {
  min?: number | null;
  max?: number | null;
  bounds: '[)' | '[]' | '(]' | '()';
  /** 文本型分档依据用：如 年龄档、银行、产品类 */
  values?: string[];
}

export interface TierRow {
  id: ID;
  /** 比例基数随第一分档依据变更，手工选用其他基数后解除。 */
  followRateBasis?: boolean;
  /** 与 keys 一一对应 */
  ranges: Range[];
  /** 本档额外前置条件，如“已达方案资格”“新人” */
  precondition?: ConditionGroup;
  /** 按保单或按场次计奖时，本档在整个奖励项中的计奖记录上限；未设置则不限。 */
  recordLimit?: number;
  output: Output;
  /** 资金来源拆分（总公司/分公司承担部分），可选 */
  fundingSplit?: { source: string; part: Output }[];
  /** 档内递增（仅命中一档、定额奖励）：本档金额 = 本档金额 + floor((分档值 − 本档下限) ÷ size) × add */
  stepUp?: { size: number | null; add: number | null };
}

export interface RankRow {
  id: ID;
  from: number; //                           名次起（含）
  to: number | null; //                      名次止（含）；百分比排名时为百分数
  byPercent?: boolean;
  output: Output;
}

/** 奖励值（每档 / 每名次段） */
export type Output =
  | { type: 'amount'; value: ParamValue } //                                   定额：元
  | { type: 'rate'; value: ParamValue; base: FieldRef } //                     比例：基数 × 比例
  | { type: 'unitPrice'; value: ParamValue; qty: FieldRef; maxQuantity?: number | null } //                 单价：数量 × 单价
  | { type: 'goods'; name: string; qty: number; unitValue?: number | null } // 实物（须登记折算单价）
  | { type: 'quota'; name: string; qty: number; cashAlt?: number | null } //   名额（如旅游名额，可折现）
  | { type: 'honor'; name: string } //                                         荣誉
  | { type: 'topUp'; target: ParamValue; actual: FieldRef } //                 补足至：max(0, 标准 − 实际)，如管理收入不足 3000 补足
  | { type: 'lottery'; times: number; poolNote?: string } //                   抽奖次数（开奖结果导入后兑现）
  | { type: 'coefficient'; value: number } //                                  系数（用于调节表）
  | { type: 'none' }; //                                                        不奖励（档位占位）

/* ------------------------------------------------------------------ */
/* 限制与调整                                                           */
/* ------------------------------------------------------------------ */

export type Control =
  /** 上限的作用层级：perObject 每个对象 / perPolicy 每张保单 / perEvent 每场活动 / perOrg 每个机构或团队（按 orgLevel） */
  | { id: ID; type: 'cap'; scope: 'perObject' | 'perPolicy' | 'perEvent' | 'perOrg'; orgLevel?: OrgLevel; value: ParamValue; measure: 'amount' | 'count' }
  | { id: ID; type: 'floor'; value: ParamValue }
  | { id: ID; type: 'times'; max: number; window: string } //                  享受次数上限，如 最多 3 次
  | {
      id: ID; type: 'quota'; total?: number | null; byOrg?: ParamValue; order: 'firstCome' | 'rank';
      /** 方案另行约定的排序依据，留空时随名额取得方式取默认值。 */
      orderBasis?: string;
      /** 启用时，各维度成员独立取得名额。total / byOrg 仅用于整体模式。 */
      groupBy?: { dimension: string; limit: number | null; orderBasis?: string };
      /** 以业务核定名单为准时，登记核定阶段、排序和同序口径。 */
      verification?: { stage?: 'admission' | 'award'; orderBasis?: string; tieBreak: string; listName: string };
    }
  /** 引用同一方案内另一奖励项已经登记的入围名单。 */
  | { id: ID; type: 'admissionRef'; source?: { rewardId: ID; quotaId: ID }; matchBasis: string }
  | {
      id: ID; type: 'coefficient'; label: string; rateTable?: boolean; when?: ConditionGroup;
      /** useActualRate 取分档依据的百分数。固定系数保留，切回固定数值时恢复。 */
      table?: { range: Range; factor: number; useActualRate?: boolean; ratePrecision?: number }[]; targetId?: ID; keyRef?: FieldRef; value?: number;
      /** 依次为计奖单位、奖励对象小计、领取机构汇总。 */
      phase?: 'objectTotal' | 'organizationPayout';
    }
  | { id: ID; type: 'deduct'; label: string; when: ConditionGroup; value: ParamValue } // 扣减
  | { id: ID; type: 'round'; mode: 'up' | 'down' | 'half'; digits: number };

export type CoefficientMode = 'when' | 'table';
export type CoefficientDraft =
  | { mode: 'when'; when: ConditionGroup; value?: number }
  | { mode: 'table'; table: NonNullable<Extract<Control, { type: 'coefficient' }>['table']>; targetId?: ID; keyRef?: FieldRef };

/* ------------------------------------------------------------------ */
/* 兑现与方案级控制                                                     */
/* ------------------------------------------------------------------ */

/** 兑现方式（V3.1 D06-14～17）：自动兑现 / 半自动兑现 / 手工兑现 / 报销制 */
export type SettleMethod = 'auto' | 'semi' | 'manual' | 'reimburse';
/** 兑现通道：佣金加款 / 预算划拨（对应 D06-10 预算下拨）/ 费用报销（兑现方式为报销制时自动带出） */
export type PayChannel = '佣金加款' | '预算划拨' | '费用报销';
/** 计税方式（D06-42） */
export type TaxMode = '合并佣金计税' | '单独计税' | '不涉及';
/** 预算超出时处理：prorate 同比例折算（D09-02）/ priority 分层兑付（D09-08）/ truncate 先到先得、额满即止（D09-09）/ warn 仅预警、人工处理 */
export type CapOverflow = 'prorate' | 'priority' | 'truncate' | 'warn';
/** 退出、追回与补还的处理方式 */
export type ClawbackAction = '未兑现部分不予兑现' | '按比例追回' | '全额追回' | '按实际重算、追回差额' | '补还原扣罚';

export interface Settlement {
  /** 兑现方式：必选，不预填（新建为 null） */
  method: SettleMethod | null;
  /** 显式选取的兑现通道（可多选）；空数组按对象及奖励形式取默认值，报销制固定为费用报销 */
  channels: PayChannel[];
  window?: { start: string | null; end: string | null }; // 兑现窗口（选择时间节点时同步写入）
  /** 兑现窗口引用的时间节点 */
  windowNode?: ID | null;
  /** 计税：方案级默认值，奖励项可覆盖（RewardItem.tax） */
  tax: TaxMode;
  /** 计税默认值已由录入人员确认；未确认时页面标注“默认值，请确认” */
  taxConfirmed?: boolean;
  evidence: string[]; //                                   兑现凭证（兑现证明材料），预置项见 utils/labels.ts EVIDENCE_OPTIONS
  /** 兑现凭证的细节要求（水印、签字等） */
  evidenceNote?: string;
  /**
   * 方案总额控制：填写预算金额（且未勾选不设预算上限）时自动启用，上限依据固定为预算金额（utils/checks.ts schemeCapActive）。
   * enabled / base 由预算金额同步，不提供单独开关；base = 'custom' / value 仅为兼容旧数据保留。
   */
  schemeCap: {
    enabled: boolean; base: 'budget' | 'custom'; value?: number | null;
    /** 超出时处理：必选，不预设（null = 未选择） */
    overflow: CapOverflow | null;
    priorityRewardIds?: ID[];
    /** 两个方案共享总额时，本方案沿用前序核定后剩余额度。仅登记兑现规则。 */
    carryover?: { sourceId?: ID; sourceName?: string; total: number | null; amountBasis: string };
    firstCome?: {
      orderBasis: string;
      tieBreak: string;
      remainder: 'partial' | 'stop' | null;
    };
  };
  /**
   * 奖励项之间的关系：both 可重复享受 / highest 择高享受 / exclusive 不可兼得 /
   * highestEach 按被统计单位择高（同一网点、同一保单满足多个奖励项时各取最高）
   */
  relations: { a: ID; b: ID; relation: 'both' | 'highest' | 'exclusive' | 'highestEach'; priorityRewardId?: ID }[];
  /** 对象为机构时的二次分配办法（奖励发到机构后内部如何分配） */
  redistribution?: string;
  /** 早期草稿中登记的方案级代领说明。 */
  proxyNote?: string;
  /** 已核定奖励的正常及例外领取安排，不参与资格判断和金额计算。 */
  recipientArrangements?: {
    id: ID;
    rewardIds: ID[];
    primary: string;
    fallback?: { when: string; recipient: string };
    listName: string;
  }[];
  /**
   * 与同期其他方案的关系（必选，不设默认值；null = 未选择）：
   *   allBoth    与同期全部方案可重复享受
   *   specified  与指定方案存在约束，逐条登记在 crossScheme（不可兼得 / 择高享受 / 本方案扣除对方已发金额）
   */
  crossSchemePolicy: 'allBoth' | 'specified' | null;
  /** 与指定方案的关系；relation = 'both' 只作说明性登记 */
  crossScheme: { schemeId?: ID; schemeName: string; relation: 'both' | 'exclusive' | 'highest' | 'deductPaid'; note?: string; /** 由主方案“子方案之间的关系”带入：规则键 */ master?: string }[];
  /** 退出、追回与补还（D09-24～27）；preset = 新建方案按对象类型预置的行（删除时须填写原因） */
  clawbacks: { id: ID; trigger: '离职/解约' | '退保/失效' | '犹豫期撤单' | '违规/套利' | '预发后实际未达' | '前期扣罚后达标' | string; action: ClawbackAction; note?: string; preset?: boolean; /** 由主方案通用规则带入：规则键 */ master?: string }[];
  /** 删除的预置行及原因 */
  removedPresets?: { trigger: string; reason: string }[];
  interpretation?: string; //                              解释修订
}

/* ------------------------------------------------------------------ */
/* 标准库（只读，由标准侧维护、导入）                                   */
/* ------------------------------------------------------------------ */

/** 基础指标（来自《新华人寿·方案管理指标库》02 指标本体） */
export interface Indicator {
  id: ID; //                 IDX-01
  name: string;
  /** 指标类别（03 指标维度的类别，取本体业务域的第一项）：保费类 / 人力类 / 佣金类 / 人数类 / 件数类 / 继续率类 / 收费率类 / 组织类 */
  category: string;
  /** 本体业务域（可多项） */
  domains?: string[];
  /** 本体类型：原子 = 直接汇总单一事实字段；派生 = 由其他本体或公式计算 */
  kind?: string;
  unit: string;
  aggregate: string; //      SUM / COUNT DISTINCT / RATIO …（程序内部代码）
  /** 汇总方式的展示名称（求和、去重计数、比率…），取自指标库 */
  aggregateLabel?: string;
  definition: string; //     口径中已固定的部分
  /** 派生本体的计算公式 */
  formula?: string | null;
  alias?: string | null;
  /** 业绩类指标（保费、件数、FYC）：适用业绩认定时间与险种折算 */
  perf?: boolean;
  /** 指标维度（来自 03 指标维度，取值来自 06 枚举值）：role=定义内含 的由定义固定、不可再选；multi=可多选 */
  slices: { dimension: string; role: string; values: string[]; code?: string; multi?: boolean }[];
  /** 指标参数（定义中参数化的部分，如阈值）；在方案中引用时填写 */
  params?: IndicatorParam[];
  dataStatus: DataStatus;
  note?: string;
  /** 已停用（上一版基础指标 IDX-xx）：已有方案与自定义指标照常回显、计算，新建或新选指标时不再提供 */
  retired?: boolean;
  /** 已停用指标在现行指标库中的对应项；to 为空 = 无对应 */
  successor?: { to: string | null; toName: string | null; note?: string };
  /** 基础本体的定义四段：统计对象、算什么量、时间锚点、范围（拆不出时为空，按 definition 整段显示） */
  parts?: { object: string; measure: string; anchor: string; scope: string };
  /** 引用本本体的常用指标编码 */
  usedBy?: string[];
}

export interface IndicatorParam {
  key: string;
  label: string;
  /** number 数值；measure 引用本方案另一指标（如 达标人力 的判定指标） */
  type: 'number' | 'measure';
  unit?: string;
  defaultValue?: number | null;
}

/**
 * 筛选项（保单筛选 D04、人员筛选 D05；pool=建议新增 为项目补充项）。
 * 与指标维度含义相同的项，名称、取值与指标库枚举值一致（enumSource）；retired 为已移出筛选的非属性项，仅供已有配置回显。
 */
export interface Dimension {
  id: ID; //                 D04-03 / D05-05 / NEW-01
  name: string;
  pool: 'D04' | 'D05' | '建议新增';
  group: '保单' | '人员' | '组织' | '活动';
  /** 本维度直接用于参与对象条件时，可选的奖励对象类型。 */
  objectTypes?: Participants['objectType'][];
  /** 标准维度库原名（九维视图行名沿用） */
  stdName?: string;
  /** 取值来源的指标库枚举编码，如 P-02、O-04 */
  enumSource?: string;
  /** 来源：指标库枚举值 X / 标准维度库 / 项目补充 */
  origin?: string;
  /** 已移出筛选：indicator 应引用指标表达 / conversion 属于折算 / time 属于时间 / merged 已并入其他项 */
  retired?: 'indicator' | 'conversion' | 'time' | 'merged';
  valueType: 'enum' | 'multiEnum' | 'number' | 'date' | 'dateRange' | 'bool' | 'text';
  options?: { value: string; label: string }[] | null;
  unit?: string;
  operators: Operator[];
  dataStatus: DataStatus;
  note?: string | null;
  landing?: string | null; // 落地判定（平台直取/派生/部分/缺口）
  sourceField?: string | null;
}

export interface OrgNode {
  id: ID;
  name: string;
  level: OrgLevel;
  children?: OrgNode[];
}
