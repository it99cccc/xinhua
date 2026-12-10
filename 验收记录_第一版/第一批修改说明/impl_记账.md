# 实施说明：联动引擎记账正确性与单据互斥

范围：议题清单 A1–A9（按统一意见第 1–3 条修订）、E3 兑现周期、统一意见第 12 条 E6、第 14 条中的预提岗位、净额口径、发放批次、现行预算四项。
未动：buildSteps / act 的审批逻辑（仅在 act 末环节通过前插入一行复核调用）、iface 的系统名称、A10 权限校验、E4 发布、E1 接口口径、C3 年度关闭。

## 一、验证结果

| 项目 | 命令 | 结果 |
|---|---|---|
| 类型检查 | `cd /tmp/p6200 && node node_modules/typescript/bin/tsc --noEmit -p .` | 0 错误 |
| 流程与记账测试 | `bash /tmp/lt/run.sh flow.ts` | 179 条断言全部通过（主流程 47 条 + 新增记账与互斥专项 132 条） |
| 路由渲染 | `bash /tmp/lt/dom.sh routes.tsx` | 312 次渲染，0 异常 |
| 界面流程 | `bash /tmp/lt/dom.sh ui.tsx` | 全部通过，未改动 ui.tsx |
| 页面入口检查（新增） | `bash /tmp/lt/dom.sh impl_ledger_dom.tsx` | 24 条全部通过，0 控制台异常 |

- `flow.ts` 与 `prototype/tests/lifecycle-flow.ts` 内容一致（`/tmp/p6200/tests` 即该目录）。
- 新增页面入口检查脚本副本：`outputs/accept/impl_记账_dom.tsx`（/tmp/p6200/impl_ledger_dom.tsx）。
- 路由渲染中经办人访问 `/accrual` 现为 403，属预提改由财务审核岗办理后的预期结果（见第五节第 6 条）。

r1 复现脚本中属于本轮范围的 P0/P1 场景已全部改写为断言（flow.ts 第 9 段，每个场景用独立初始数据），每个场景结束时校验恒等式：
池流水合计 = 方案合计（占用、已兑现、预提、预占）；现行预算 = 占用 + 已释放；已兑现 ≤ 占用；预提余额 ≤ 未兑现占用；各桶无负数；结清、终止后预提余额为 0 且占用 = 已兑现。

未改写为断言的 r1 场景：越权发起（H19）、调剂与下拨的审批人（I）、年度池动用（J）、变更改科目或期间后的预算池（G 后半），分属 A10、B 组、C3，由下一位工程师处理。

## 二、三个通用机制（utils/engine.ts）

1. **在办锁**：`isBusy(doc)` = 待提交、审批中、已退回、已撤回，或已通过待推送。同一方案同一期次的兑现单、同一机构渠道的预提单、同一方案的评价单、变更单、预算调整单、终止单，各只允许一张在办。重复发起时：兑现报错并提示在原单重提或作废；预提同月份、评价返回原单。
2. **在办扣减**：`holdSettle`（在办兑现）、`adjustDownRoom`（可调减上限）、`clawRoom`（可追回上限）、`dueAmount`（系统应兑）、`accrualCap`（预提上限）、`terminateFloor`（部分终止保留下限）。所有上限统一从这几个函数取，页面显示与引擎校验同源。
3. **通过时复核**：`recheck(c, doc)` 在末环节通过前（以及无审批环节直接办结前）按当时余额重新校验兑现、追加与调减、追回、终止；不满足时抛 BizError，单据停留在当前环节，提示退回发起人调整。预提单通过时不拦截，而是按当时已兑现逐行重新核定。

## 三、各议题落实

**A1 原单重提与作废**
- 九类单据统一：`resubmit(c, docId, patch)`。预提、兑现、评价单转回待提交后在单据页修改；立项、变更、预算调整、下拨、追回、终止按 patch 修改后立即重新提交。沿用原单号，从第一环节重走；历次审批轨迹存入 `doc.history`，`doc.round` 记报送次数，审批轨迹按报送次数分段显示。
- 立项、变更重新提交时自动复用已退回或已撤回的原单，不产生第二张单。
- `discardDoc`：从未提交的草稿直接删除；进过审批的单据作废留痕（新状态 `voided` 已作废），须填原因。`deleteScheme` 删除子方案草稿，`discardChange` 放弃变更草稿。
- 单号改为取同类最大尾号加一，删除草稿后不会重号。
- 页面：单据页有“删除草稿 / 作废 / 修改后重新提交 / 按当前版本重新生成”；主方案页子方案草稿有“删除”；档案页有“放弃变更”；已退回、已撤回单据进入发起人待办。

**A2 期次顺序**
- 前一期兑现单审批通过（或已核销）后方可生成后一期；`duePeriods` 返回项带 `blocked` 说明，页面显示原因而不是按钮。
- 系统应兑 = 累计应兑 − 已兑现净额 − 已追回 − 已折算压降 − 全部在办兑现（含草稿）。
- 同批推送按统计期止日升序核销；全部期次核销且无在途兑现单后才结清并释放结余。

**A3 版本**
- 兑现单按统计期止日所处版本计算（`versionAt`），生效日之前的期次仍按旧版本；版本不符的兑现单不得提交，提示“按当前版本重新生成”（`regenSettle`，在原单重算，清除原特殊调整与导入清单）。
- 版本记录显示“当前生效 / 已批准待生效 / 已失效”。应兑测算基数按版本取（`costBaseAt`），不随预算追加、调减变化。

**A4 终止互斥**（按统一意见第 3 条）
- 阻塞终止：审批中或已审定待推送的兑现单、审批中的变更单、审批中的预算调整单。待提交、已退回、已撤回的不阻塞，终止通过时自动作废（从未提交的草稿直接删除）。
- 终止单审批中：不得生成、提交、重新生成、推送该方案兑现单，不得办理预算调整。
- 终止日期须在方案期间内且不早于发起日；部分终止保留金额下限为截至终止日应兑未兑、上限为未兑现占用，弹窗给默认值并随日期联动；部分终止后保留预算调整入口。
- 已终止状态不被兑现核销覆盖；部分终止方案在终止结算核销后归为已终止。

**A5 追回与调减**
- 上限扣除在办同类单据与在办兑现，通过时复核。
- 追回可从原兑现单发起（单据页“发起追回”，或兑现中心选择原兑现单）：人员须在原兑现明细内，个人追回不超过其应兑金额（扣除已追回与在办追回），追回单记录原兑现单。
- “下期抵扣”要求方案仍有后续期次；后续期次兑现单自动带出抵扣（`payload.offsets`），实发 = 应兑 − 抵扣，预算核销仍按应兑，批次推送按实发。
- 净额为负的批次接口业务名为“奖励扣回”。

**A6 预提**
- 月份须为最近已通过月份的下一个月；预提余额为零的空档月份可跳过（为兼容初始数据 1 月到 7 月的间隔）；已通过月份不得补做或重做；不得生成未来月份；同一机构渠道一张在办。
- 单行上限 = 预算占用 − 已兑现，调整时即拦截。通过时按当时已兑现重新核定，记录提交金额与重核说明。
- 方案结清、终止时即时冲回预提余额，并生成 SAP“预提冲回”接口记录；部分终止时压降到保留金额以内。
- 台账登记型方案期间已结束未结算的，按未兑现占用预估纳入预提。

**A7 现行预算**
- `rt.estimate` 改为现行预算（立项金额，追加加、调减减），新增 `origEstimate`（原立项预算）、`targetBudget`（变更单批准的变更后预算）。调减流水只记占用减少，不计入已释放，保证“现行预算 = 占用 + 已释放”。
- “需办理预算调整”待办只在变更后预算与现行预算不一致且无在办调整单时出现；追加预占同步记入 `rt.reserved`。

**A8 兑现单校验**
- 台账登记型未导入清单不得提交；末期应兑为 0 须确认后提交（页面弹确认框）；特殊调整后个人应兑不得为负；导入清单前提示将覆盖现有明细与特殊调整；清单合计不得为负。

**A9 评价口径**
- 实际投入取已兑现净额；金额类产出显示投产比，人数类只显示单位投入（元/人）；目标实际值、产出、达标人数由 `execOf` 同源推导；同类基准取同方案子类已评价方案均值。显示统一用 `roiText(m)`。

**E3 兑现周期**
- `settleCycle(s)` 读奖励项逐期配置：自然月或相对周期为按月，季度为按季，未配置为期满一次（期次名“全期”）。档案页显示兑现周期。

**E6 预算超出处理**
- 生成兑现单时：同比例折算、额满即止自动压降到可兑预算内，明细逐人带原应兑、折算系数、折后应兑（`SettleRow.raw / factor`，`payload.scale`），压降部分不在后续期次补发；仅预警、分层兑付、未配置的维持硬拦截。

**第 14 条**
- 预提由财务审核岗生成并提交：引擎校验岗位，页面按渠道选择，可生成月份由系统限定。
- 兑现中心累计兑现为净额（已核销 − 已追回）并注明口径。
- 发放批次按渠道分批（`pushCommission` 第三参数 channel），人数按工号去重。
- 单据页、档案页的方案摘要传入现行预算。

## 四、新增导出与类型字段

**utils/engine.ts**（原有导出名全部保留）
`isBusy` `inFlight` `isReturned` `busyDocs` `holdSettle` `cutSum` `settleRoom` `adjustDownRoom` `clawRoom` `accrualCap` `dueAmount` `terminateFloor` `recheck` `resubmit` `ResubmitPatch` `discardDoc` `deleteScheme` `discardChange` `accrualState` `DuePeriod` `offsetState` `regenSettle` `clawableOf`

签名变化（均为末尾新增可选参数，原调用不受影响）：
`submitDraft(c, id, note?, opt?: { confirmZero })`、`genAccrual(c, month, channel?)`、`pushCommission(c, month, channel?)`、`submitInitiation(..., reuse?)`、`createAdjust(c, x, reuse?)`、`createAllocate(..., reuse?)`、`createClawback(c, x, reuse?)`（x 新增可选 `settleDocId`）、`createTerminate(c, x, reuse?)`；`duePeriods` 返回项新增 `blocked?`。

**utils/lc.ts**
`versionAt` `versionState` `costBaseAt` `SettleCycle` `SETTLE_CYCLE_NAME` `settleCycle` `periodsOf` `settlePay` `roiText`；`DOC_STATUS` 增 `voided`；`execOf` 新增第 4 个可选参数与返回字段 `outputLabel / outputUnit / outputTarget / output / rate`；`evalMetrics` 新增第 4 个可选参数 `{ masterTargets, peers }`。原字段均保留。

**types/lifecycle.ts**
- Runtime：`origEstimate?` `targetBudget?`，`versions[].base?`
- DocStatus：`'voided'`
- Doc：`round?` `history?`
- SettleRow：`raw?` `factor?`
- DocPayload：`periodEnd?` `scale?` `offsets?` `zeroConfirmed?`；预提行 `settledAt? cap? submitted? recheck?`；追回行 `rowId?`
- EvalMetrics：`gross? clawed? roiShown? unitCost? outputTarget? benchmarkN? benchmarkUnitCost?`

## 五、未做完与有意调整

1. **引擎未拆分**：仍为单文件 `utils/engine.ts`（约 1030 行），没有拆到 `utils/engine/*`。原因是下一位工程师还要在同一文件改审批逻辑，拆分会放大合并冲突。
2. **主方案的编辑与删除未做**：只做了子方案草稿、单据草稿、变更草稿的删除。
3. **终止互斥比统一意见略严**：审批中的预算追加单也阻塞终止（统一意见只列调减单）。理由是追加在审时终止会留下无主预占。如需放开，改 `terminateBlockers` 一处即可。
4. **调减在办时未拦截兑现提交**：调减单审批期间仍可提交兑现单，冲突由调减单末环节的通过时复核拦截（测试中已覆盖）。结果是调减单会停在末环节，须退回调整。
5. **预提审批流程改了初始流程数据**：`mock/lifecycle.ts` 中预提流程由“渠道部门负责人审核 → 财务审核”改为“渠道部门负责人确认 → 预算管理岗复核”，避免财务岗自己审自己发起的单；权限项 `accrual.create` 由经办人移到财务审核岗。这属于 B 组流程数据，下一位工程师可按审批链定稿再调。
6. **经办人不再能进入月度预提页**：页面准入权限项在 `utils/guard.ts`（非本人归属）中为 `accrual.create` 或 `approve`，经办人两者皆无。经办人仍可在方案档案“预提与兑现”页看到本方案预提记录。如需经办人只读查看预提页，需在 guard.ts 增加权限项。
7. **方案结清时的在审单据**：结清（含终止结算核销）时，该方案仍在审批中的预算调整单、变更单由系统退回并作废、释放预占。这是统一意见未写明、本轮补的处理，请审批管理方确认口径。
8. **E3 其余内容未做**：兑现明细展开到保单、预提行展开到人、导出 CSV 不在本轮任务范围。
9. **E6 配置锁定未做**：“预算超出处理配置立项后锁定，只能经变更单修改”在方案配置页（`pages/scheme/*`），非本人归属。
10. **需其他工程师配合的非归属文件**
    - `store/boot.ts`：数据结构含义有变化（`estimate` 改为现行预算、新增 `voided` 状态等），建议把 `SCHEMA_VERSION` 加一，避免浏览器里旧的本地数据与新口径混用。本轮未改该文件。
    - `pages/Evaluation.tsx`：评价单查找已兼容 `voided`；投产比展示建议改用 `roiText(m)`，调用 `evalMetrics` 时传入 `peers` 才有同类基准，否则显示“暂无同类已评价方案”。
    - `pages/budget/*`、`pages/Monitor.tsx`、`pages/Workbench.tsx`：如有“立项预算”字样且取 `rt.estimate`，含义已是现行预算，用词建议同步；原立项预算取 `rt.origEstimate`。
    - `finalizeSettle` 仍向“智慧投产分析平台”写接口记录（原有逻辑，E1 范围，本轮未动）。
11. **mock/lifecycle.ts 只做了最小改动**：预提发起人改为李敏并带渠道、流程与权限项如上；未补充折算、下期抵扣、已作废单据等初始示例数据，这些状态目前只在测试中构造。
