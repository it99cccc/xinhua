# 实施说明：路由守卫、本地数据版本、管理视角与分析页面

对应议题：C1（按 P0）、C2、F3、D1、D2、D3，以及前端质量 G-1、G-2、G-4、G-6、G-7、G-9、G-12、C-6。
验证脚本：`/tmp/p6200/impl_guard.tsx`（副本在本目录），`bash /tmp/lt/dom.sh impl_guard.tsx`，68 项全部通过；`routes.tsx` 312 次渲染 0 异常（另有 69 次按守卫规则显示“无权查看”，脚本已单列）；`ui.tsx` 全部通过；`tsc` 0 错误。

## 一、改了什么

### 1. 路由守卫（C1、C2）
- 新建 `utils/guard.ts`，`App.tsx` 用两个包装组件接入，各详情页内部未改：
  - `<Page page>`：页面级权限，不具备时显示“无权查看”结果页（403，带“返回工作台”）。
  - `<Scope of>`：详情页数据范围，`archive / config / master / pool / doc` 五类；对象不存在时放行给页面自身的 404。
- 草稿可见范围（C2）：`seeScheme` 在 `canSeeScheme` 之上加一条——草稿只在本机构办理范围（`canOperate`）内可见，上级机构只能看到下级“已提交立项及以后”的方案。`store/lifecycle.tsx` 的 `visible` 已改用它，所以凡是基于 `visible` 的列表（方案中心子方案视图、工作台、预算占用、监控、评价）已同步生效。
- 草稿配置区（`/schemes/:id/*`，草稿状态）：只对“办理范围内且具备 plan.edit”的岗位开放，其余一律 403。这是在路由层堵住“跨机构、跨岗位编辑他人草稿”，因为 `SchemeShell` 的只读判断不在本路范围。
- 菜单：预提、兑现各按自身权限显示；“基础配置”下新增“方案分类与编码”（`/library/categories`，`React.lazy + Suspense`）；用户下拉顶部加灰字“切换登录用户”。
- 删除了给 body 加 `design-off` 类的语句；`main.tsx` 的 HashRouter 加了 v7 future flags。

### 2. 本地数据版本与容错（F3）
- `store/boot.ts` 重写：方案与全生命周期数据合并为一份（键 `xinhua-plan-lifecycle-data`），一次写入、共用错误处理；写入失败时页面顶部显示“本机存储空间不足，最近的修改未能保存”。
- 三重校验，任一不符即按初始数据重建，不做迁移：
  1. `SCHEMA_VERSION` 常量（当前为 3）；
  2. 初始数据标识 `seedMark`：对 `buildSeed()` 结果整体取指纹，种子的结构或内容一变即重建，不依赖有人记得改版本号；
  3. 关键结构校验：各数据集合齐全、`settings` 下两层键齐全（flows、perms、alert、budget 等）、方案具备 id / status / basic。
- 启动时清理旧键：`xinhua-plan-entry-6200-v1`、`xinhua-plan-lifecycle-schemes-v1`、`xinhua-plan-lifecycle-state-v1`。
- `run` 与 `updateScheme` 改走同一提交通道（`commit`），都基于最新数据，同一事件内先后调用不再互相覆盖（G-7）。`updateScheme` 的更新时间改用业务时钟。
- 新建 `components/ErrorBoundary.tsx`，挂在 `main.tsx` 顶层：“页面加载出现异常”，提供“返回工作台”“恢复初始数据”（带二次确认）。
- 新建 `utils/form.ts`（见下）；`useAct` 拦截弹窗按钮“知道了”改为“确定”。

### 3. 管理口径（D1）
- `Workbench.tsx`、`Budget.tsx`：总公司、分公司增加“全辖 / 本级”切换，默认全辖；中支不显示切换，注明“所属分公司口径”。
- `Budget.tsx`：指标卡与下方列表取同一范围（原先卡片只汇总本级、表格列全部，对不上）；新增“按机构汇总”表（含合计行、占用率、执行率，点击行筛选该机构）；预算池明细可切换“余额与执行 / 额度构成”两组列。
- `PoolDetail.tsx`：新增“额度构成”区块（系统划拨 + 上级下拨 − 下拨下级 + 调剂净额 = 现有额度，从池流水汇总）；流水增加“释放”“变动后可用余额”列。下拨、调剂弹窗与引擎调用未动，仅调剂表单改用 `validate`。
- 三个页面金额统一：列头带单位（元 / 万元），金额固定两位小数，零值显示 0.00，仅“无此项变动”显示“—”；补了空状态文案。

### 4. 执行监控（D2）
- `Monitor.tsx`：原“机构汇总”页签改为“汇总分析”（地址仍为 `?tab=org`）：可切换 按机构 / 按方案大类 / 按预算科目，口径可切换 在期方案 / 年度累计，逐层下钻到方案档案。
  - 按机构：总公司→分公司→执行机构→子方案；分公司从执行机构起；中支直接到子方案。
  - 列：预算占用、累计应兑、应兑占预算占用、已兑现净额、实际投入、保费产出与投产比、人数类产出与单位投入（元/人）。
- 在期方案表、预警中心保留；非法页签参数回退到默认页签。

### 5. 评价与对标（D3）
- `Evaluation.tsx` 页签：方案评价（保留）、投产分析（新增）、机构对标（原“同类对标”改造）、推荐萃取（新增）、方案模板库（保留，加“使用次数”列）。
  - 投产分析：机构、渠道、期间（年度 + 季度）、方案大类四个筛选；汇总表 全辖→机构→大类→子方案→方案档案评价页签。
  - 机构对标：选定大类（可再选子类），各机构投入、产出、投产比或单位投入并排；下方子方案明细勾选两个同子类方案后并排对照规则摘要（`schemeOneLine`、`rewardNarrative`）、成本与成效。
  - 推荐萃取：评价等级为优秀且尚未萃取的方案，跳方案档案办理。
- 页头说明里“评价结果同步智慧投产分析平台”已改掉（统一意见 E1：该平台不再作为接口对象）。

## 二、新增导出

| 文件 | 导出 |
|---|---|
| `utils/guard.ts` | `hasPerm`、`PAGE_PERMS`、`PageKey`、`canPage`、`seeScheme`、`seeSchemeDetail`、`enterConfig`、`seeMaster`、`seePool`、`seeDoc`、`onDocChain` |
| `utils/form.ts` | `validate(form)`（未通过返回 undefined，不抛出）、`openForm(form, values?)`（先重置再赋值）、`pickTab(value, allowed, fallback?)` |
| `utils/analysis.ts` | 事实与聚合：`Fact`、`facts`、`scopeFacts`、`rollup`、`total`、`Agg`、`Dim`、`DIM_NAME`、`dimKey`、`dimLabel`、`metricsOf`、`split`、`quarterOf`、`ANALYSIS_STATUS`；预算池：`quotaOf`、`Quota`、`poolRows`、`sumPools`、`scopePools`、`scopeOrgOf`、`poolsByBranch`；格式：`fmtYuan`、`fmtWan`、`fmtRate`、`fmtRoi` |
| `components/drill.tsx` | `DrillTable`（`mode: 'exec' | 'roi'`） |
| `components/ErrorBoundary.tsx` | 默认导出 |
| `store/boot.ts` | `SCHEMA_VERSION`、`DATA_KEY`、`USER_KEY`、`boot`、`commit`、`subscribe`、`persistFailed`、`clock`、`reload`、`restore`、`resetAll`。**已移除** `SCHEME_KEY`、`LC_KEY`（src 内无其他引用） |

`store/index.tsx`、`store/lifecycle.tsx` 的对外接口（`useStore`、`useLC`、`useAct`、`currentUser`、`resetDemo`）不变。

## 三、权限项对应关系

| 路由 | 准入 |
|---|---|
| `/budget`、`/budget/pools/:id` | `budget.view`；明细另校验预算池范围 |
| `/monitor` | `monitor.view` |
| `/accrual` | `accrual.create` 或 `approve` |
| `/settlement` | `settle.create` 或 `settle.push` 或 `approve` |
| `/evaluation` | `eval.view` |
| `/system` | `sys.manage` |
| `/schemes/new` | `plan.edit` |
| `/archive/:id` | `seeSchemeDetail`：方案查询范围；非草稿方案对其单据的发起人、审批链办理人放行 |
| `/schemes/:id/*` | 草稿：`canOperate` 且 `plan.edit`；非草稿同档案 |
| `/plans/:id` | `canSeeOrg`，或其下有本人可见的子方案（上级已发布方案对下级可见） |
| `/docs/:id` | `canSeeOrg`，或发起人、审批链办理人；预算调整 / 下拨单另对相关预算池的查询岗位放行 |

需要知会的三点：
1. **预提、兑现没有独立的查询权限项**，按要求沿用现有项，未改 types。结果是：系统管理员看不到“月度预提”“兑现中心”；渠道方案管理岗看不到“月度预提”（另一路已把 `accrual.create` 从经办人移到财务审核岗）。如甲方要求这两个岗位可查询，需在 `PERMS` 增加查询权限项，`PAGE_PERMS` 改一行即可。
2. **系统管理员看不到任何草稿**（管理员不在任何机构的办理范围内），与“草稿只在本机构办理范围内可见”一致。
3. 预算池范围用的是 `poolsFor`（本级及下辖 + 所属分公司的池），不是字面的 `canSeeOrg`，以便中支能打开自己实际使用的分公司预算池；分公司岗位不能打开总公司预算池。

## 四、留给引擎 / 流程负责人的接入点

1. `pages/scheme/SchemeShell.tsx` 的 `readonly` 仍只看状态。路由层已拦住无权人员进入草稿配置区，但页面内应补 `!canOperate(...) || !can('plan.edit')`，可直接用 `enterConfig`。
2. `pages/plan/Archive.tsx:133` 的“进入配置”对所有人显示，同机构财务、预算、负责人点击会到 403，应按 `own && can('plan.edit')` 隐藏。`DocPage.tsx` 里变更单被退回后“变更后版本”链接同理（草稿状态下审批人会到 403）。
3. 列表过滤：`PlanList.tsx` 的 `kids`、`PlanDetail.tsx` 的子方案列表直接取 `lc.runtimes`，未经 `seeScheme`，上级机构在主方案下仍能看到下级草稿子方案的名称与金额（点进去是 403）。需接入 `seeScheme`。`utils/insight.ts` 的 `sees` 同样未含草稿规则（目前只影响在期方案预警，无实际泄露）。
4. 下级用户看上级已发布方案的档案时，“单据”页签里上级的单据链接会到 403。是否放开由流程负责人定，改 `seeDoc`。
5. 引擎各发起动作的权限与办理范围校验（A10）可复用 `hasPerm`。
6. `pages/System.tsx` 的“恢复演示数据”文案未改（不在本路范围）；`resetAll` 接口不变，现在会先在内存重建再刷新。
7. `pages/SchemeCreate.tsx` 的 `updatedAt` 仍用真实时间，可改用 `store/boot.ts` 的 `clock()`。
8. 其余页面的 `await form.validateFields()` 未替换（G-4 列出的 PlanList、PlanDetail、Archive、DocPage、SettleCenter、Params），直接换成 `validate(form)` 即可。
9. 流水事项名称：`quotaOf` 按事项名归类（含“调剂”“上级下拨”“下拨”“划拨”），其余额度变动计入“其他变动”。若引擎新增改变额度的事项（如年度关闭作废、结转），会显示在“其他变动”，需要单列时改 `quotaOf`。
10. 模板“使用次数”只显示 `Template.uses`，累加仍需引擎在“按模板新建”时处理。
11. `evalMetrics` 只调用未复制。评价单已通过的方案取评价单里的指标快照，其余取实时计算。

## 五、口径说明（与任务描述有出入之处）

- **全辖额度**：任务写的是“本级现有额度 + 已下拨下级”。实际数据里分公司还有预算管理系统直接划拨的池（湖北、浙江合计 1,820 万元），按该公式会漏掉这部分额度，而它们的占用又会计入全辖占用。所以实现为“范围内各池现有额度合计”——下拨时额度从上级池转到下级池，各池互不重叠，直接相加不重复。总公司 2026 年度：全辖 31,820.00 万元 = 本级 16,500.00 + 下辖 15,320.00（其中上级下拨 13,500.00、直接划拨 1,820.00）；预占 140.00、已占用 3,055.78、已兑现净额 2,922.12、可用 28,624.22，均与 9 个池逐池合计一致。
- **执行机构**：分公司（或总公司）统一制定的规则配置型方案，按 `execOf().byOrg` 的执行占比分摊到各执行机构，分摊后各方案合计不变；台账登记型归制定机构本级。这样分公司负责人能看到中支一层，但**预算占用按执行占比分摊是展示口径，不是真实的额度划分**，页面上已注明“按各执行机构的执行占比列示”。如甲方不接受，把 `facts()` 里的分摊去掉即回到按制定机构汇总。
- **已兑现净额**：统一从预算池流水按方案汇总（兑现核销扣除追回冲减），不依赖 `Runtime.settled` 的含义，事实行合计与各池已兑现合计一致（2,929.45 万元，含 2025 年度池）。
- **实际投入**：取 `evalMetrics().cost`。当前口径下，尚未兑现的在期方案投入为 0，投产比显示“—”。
- **期间筛选**：按方案期间止日归属年度与季度。

## 六、未做完或未验证的部分

- 验证全部在 jsdom 下完成，没有在真实浏览器里看过版式；宽表用了横向滚动，实际观感未确认。
- `flow.ts` 在我最后一次运行时有 4 项失败（数量随另一路的修改在变），都落在引擎与演示数据里，本路未处理也未逐项排查。
- 对标数据偏少：机构对标目前基本只有湖北有数据，浙江仅一个已评价方案，跨机构并排的效果要等演示数据补齐（F4）。
- “本级 / 全辖”切换在分公司视角下两种口径数字相同（目前没有中支级预算池），功能在但演示不出差异。
- 机构对标的两方案对照，规则摘要只取每个奖励项“奖励标准”的前三行，没有做逐字段差异高亮。
- 错误边界的“恢复初始数据”在 jsdom 下只验证了显示与 `restore()` 本身，没有验证点击后的整页刷新。
