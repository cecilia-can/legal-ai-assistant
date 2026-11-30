# 低置信度拒答门槛校准

## 范围

- 数据集：`real-buy-sale-contract-v2` 的 `development` 分组，39 题：34 个正例、5 个无答案题。
- 检索参数固定为上一轮开发集候选：候选池 10、关键词最低分 0.4、RRF=100、平衡重排权重。
- 每题仅调用一次 embedding 检索；随后在本地比较 5 组拒答门槛。
- 原始运行报告：[retrieval-tuning-development-confidence.json](../data/retrieval-evaluation/reports/retrieval-tuning-development-confidence.json)。该 JSON 的 `recommendation` 采用了已废弃的“无答案优先”规则；本文件记录经召回约束修正后的结论。

## 结果

| 门槛 | 核心 Recall@5 | 无答案准确率 | 结论 |
| --- | --- | --- | --- |
| 关闭 | 26/34（76.5%） | 2/5（40%） | 当前基线 |
| 向量 ≥0.55、关键词 ≥0.40 | 26/34（76.5%） | 2/5（40%） | 无收益 |
| **向量 ≥0.60、关键词 ≥0.40** | **26/34（76.5%）** | **3/5（60%）** | 当前开发集候选 |
| 向量 ≥0.65、关键词 ≥0.50 | 26/34（76.5%） | 3/5（60%） | 无额外收益 |
| 向量 ≥0.60、关键词 ≥0.50、要求双通道一致 | 15/34（44.1%） | 5/5（100%） | 误拒答过多，排除 |

选择规则为：候选的核心 Recall@5 不得比关闭门槛的基线低超过 5 个百分点，再按无答案准确率排序。因此选择第三行，而不是最后一行。

## 建议配置与限制

候选环境配置为：

```dotenv
RAG_CONFIDENCE_GATE_ENABLED="true"
RAG_MIN_EVIDENCE_VECTOR_SIMILARITY="0.60"
RAG_MIN_EVIDENCE_KEYWORD_SIMILARITY="0.40"
RAG_MIN_EVIDENCE_LEXICAL_COVERAGE="0"
RAG_REQUIRE_EVIDENCE_CHANNEL_AGREEMENT="false"
```

这仍不是生产启用结论：仅有 5 个无答案题，3/5 的提升不稳健。下一步必须使用未参与调参的 `holdout` 分组，以完全相同配置独立运行；只有正例召回没有明显下降且无答案表现可接受，才可将环境变量启用。

## 扩充后的预验收线

开发集已扩充为 15 道无答案题。后续拒答校准只有同时满足下列条件，才能进入 holdout：

- 无答案准确率至少 12/15（80%）；
- 核心 Recall@5 相比关闭门槛的基线下降不超过 5 个百分点。

否则应继续在开发集改进，不消耗 holdout 的独立验收价值。

## 历史记录：扩充开发集的通过配置（v2.1，已失效）

扩充后 49 道开发题的运行报告为 [retrieval-tuning-development-v2.1-lexical-coverage.json](../data/retrieval-evaluation/reports/retrieval-tuning-development-v2.1-lexical-coverage.json)。通过预验收的唯一候选为：

```dotenv
RAG_CONFIDENCE_GATE_ENABLED="true"
RAG_MIN_EVIDENCE_VECTOR_SIMILARITY="0.60"
RAG_MIN_EVIDENCE_KEYWORD_SIMILARITY="0.40"
RAG_MIN_EVIDENCE_LEXICAL_COVERAGE="0.20"
RAG_REQUIRE_EVIDENCE_CHANNEL_AGREEMENT="false"
```

其核心 Recall@5 为 25/34（73.5%），相对于无门槛基线 26/34（76.5%）下降约 2.9 个百分点；无答案准确率为 12/15（80%）。

该记录已被 v2.2 标签审核取代：v2.1 中有 7 道正例的核心依据错误，另有 1 道应为正例的个人信息题被误标为无答案题。因此，v2.1 的“通过预验收”结论不可用于 holdout 或生产启用。

## 标签审核后的重新校准（v2.2，当前有效）

- 数据集：`real-buy-sale-contract-v2.2-label-audited` 的 `development` 分组，49 题：35 个正例、14 个无答案题。
- 运行报告：[retrieval-tuning-development-v2.2-label-audited.json](../data/retrieval-evaluation/reports/retrieval-tuning-development-v2.2-label-audited.json)。
- 候选池、关键词最低分、RRF 和平衡重排权重保持不变；每题只调用一次 embedding 检索，随后本地重放 5 组拒答门槛。

| 门槛 | 核心 Recall@5 | 无答案准确率 | 预验收结论 |
| --- | --- | --- | --- |
| 关闭 | 31/35（88.6%） | 3/14（21.4%） | 仅作召回基线 |
| 向量 ≥0.60、关键词 ≥0.40、词面覆盖 ≥0 | 31/35（88.6%） | 4/14（28.6%） | 拒答不足 |
| 词面覆盖 ≥0.10 | 31/35（88.6%） | 7/14（50.0%） | 拒答不足 |
| 词面覆盖 ≥0.20 | 29/35（82.9%） | 11/14（78.6%） | 未达 80%，且较基线下降约 5.7 个百分点 |
| 词面覆盖 ≥0.30 | 24/35（68.6%） | 13/14（92.9%） | 误拒答过多 |

结论：**当前没有配置同时满足预验收线**（无答案准确率至少 80%，且 Recall@5 相比无门槛基线下降不超过 5 个百分点）。不得运行 holdout，也不得启用拒答门槛到生产。

`词面覆盖 ≥0.20` 是最接近门槛的候选：仍错误接受 `no-answer-labor-probation`、`no-answer-trademark-license` 和 `no-answer-patent-infringement`，同时错误拒答 `cc-584-loss-compensation` 与 `no-answer-personal-information`。下一步应先改进证据一致性信号，而不是直接降低或提高单一阈值。

## 历史记录：特征短语一致性校准（v2.2，已被语料审计取代）

报告：[retrieval-tuning-development-v2.2-distinctive-evidence.json](../data/retrieval-evaluation/reports/retrieval-tuning-development-v2.2-distinctive-evidence.json)。

本轮新增去泛词后的特征短语覆盖率和独立短语数。它会排除“合同、约定、应当、如何”等通用问法，再要求候选覆盖余下的事实或法律主题短语。结果如下：

| 词面覆盖 / 特征覆盖 / 最少短语数 | 核心 Recall@5 | 无答案准确率 | 结论 |
| --- | --- | --- | --- |
| 0.10 / 0.15 / 1 | 31/35（88.6%） | 7/14（50.0%） | 拒答不足 |
| 0.15 / 0.20 / 1 | 30/35（85.7%） | 11/14（78.6%） | 最接近，但未达 80% |
| 0.20 / 0.20 / 1 | 29/35（82.9%） | 11/14（78.6%） | Recall 下降过多且拒答仍不足 |
| 0.15 / 0.30 / 2 | 30/35（85.7%） | 11/14（78.6%） | 无额外收益 |

该信号本身可解释且已通过单元测试，但未让剩余三个误接受题达到拒答条件。随后，候选来源诊断发现 `no-answer-labor-probation` 的 Top-1 是当前活动语料《劳动合同法》第十九条，且直接回答问题；该题已转为正例。因此 v2.2 的拒答分母和结论不再有效，holdout 继续隔离，必须以 v2.3 数据集重新校准。

## 语料审计后的重新校准（v2.3，已通过开发集预验收）

- 数据集：`real-buy-sale-contract-v2.3-corpus-audited` 的 `development` 分组，49 题：36 个正例、13 个无答案题。
- 运行报告：[retrieval-tuning-development-v2.3-corpus-audited.json](../data/retrieval-evaluation/reports/retrieval-tuning-development-v2.3-corpus-audited.json)。
- 无门槛基线：核心 Recall@5 为 32/36（88.9%）；预验收最低 Recall@5 为 83.9%，无答案准确率最低为 11/13（80%）。

通过预验收的推荐配置为：

```dotenv
RAG_CONFIDENCE_GATE_ENABLED="true"
RAG_MIN_EVIDENCE_VECTOR_SIMILARITY="0.60"
RAG_MIN_EVIDENCE_KEYWORD_SIMILARITY="0.40"
RAG_MIN_EVIDENCE_LEXICAL_COVERAGE="0.15"
RAG_MIN_EVIDENCE_DISTINCTIVE_COVERAGE="0.20"
RAG_MIN_EVIDENCE_DISTINCTIVE_SPAN_COUNT="1"
RAG_REQUIRE_EVIDENCE_CHANNEL_AGREEMENT="false"
```

该配置的核心 Recall@5 为 31/36（86.1%，较基线下降约 2.8 个百分点），无答案准确率为 11/13（84.6%），来源准确率为 37/185（20.0%）。它是目前唯一同时满足两项预验收线的候选。

仍被错误接受的无答案题是商标许可备案和专利侵权赔偿；前者被民法典中的技术许可条款吸引，后者被民法典的一般侵权损害赔偿条款吸引。这两个结果说明“可接受”不等于对专门法问题已有充分、直接依据；但在当前预先约定的门槛下，该配置已达到进入独立 holdout 验收的条件。`no-answer-personal-information` 被误拒答，原因见报告；它计入 Recall 取舍，不能被忽略。

下一步只能固定上述配置，对从未参与调参的 holdout 运行一次独立评测；不得再以 holdout 结果反向调整任何阈值或权重。

## 保留集独立验收（v2.3 冻结配置，未通过）

- 运行报告：[retrieval-holdout-v2.3-frozen-config.json](../data/retrieval-evaluation/reports/retrieval-holdout-v2.3-frozen-config.json)。
- 本次只运行一次，使用开发集预验收时冻结的完整检索与拒答配置：`rerank`、Top-5、候选池 10、RRF 常数 100，及上文列出的全部拒答门槛。
- 保留集共 21 题：18 个正例、3 个无答案题；其标签和问题此前未用于参数选择。

| 指标 | 开发集预验收 | holdout 独立结果 | 验收判断 |
| --- | --- | --- | --- |
| 核心 Recall@5 | 31/36（86.1%） | 15/18（83.3%） | 正例召回尚可，但低于开发集 |
| 无答案正确拒答 | 11/13（84.6%） | 0/3（0%） | **未通过** |
| 严格切片级标签命中密度 | 37/185（20.0%） | 17/104（16.3%） | 仅作标签覆盖诊断，不等同实用相关性精确率 |

结论：当前拒答门槛**没有通过独立验收**。不得把该候选配置写入生产 `.env`，也不得在生产启用 `RAG_CONFIDENCE_GATE_ENABLED=true`。本次 holdout 已被消耗；后续优化必须只在开发集进行，并在形成新的冻结候选后另建一份未参与调参的新 holdout 进行最终验收。保留集的失败现象可以记录为泛化风险，但不得用其反向挑选阈值、权重或规则。

## 扩充开发集后的专题锚点重校准（v2.4，仅开发集通过）

- 数据集：`real-buy-sale-contract-v2.4-ood-rejection-expanded` 的 `development` 分组，61 题：36 个正例、25 个无答案题。
- 扩充范围和无答案审核：[development-ood-rejection-expansion-v2.4.md](./development-ood-rejection-expansion-v2.4.md)。
- 运行报告：[retrieval-tuning-development-v2.4-topic-anchor.json](../data/retrieval-evaluation/reports/retrieval-tuning-development-v2.4-topic-anchor.json)。
- 每题只采集一次候选；本地重放 49 组配置（向量/关键词、词面、特征短语、专题锚点开关）。此前 holdout 没有参与此次比较。

推荐候选为：

```dotenv
RAG_RETRIEVAL_MODE="rerank"
RAG_TOP_K="5"
RAG_CANDIDATE_POOL="10"
RAG_RRF_K="100"
RAG_MIN_VECTOR_ONLY_SIMILARITY="0.55"
RAG_MIN_KEYWORD_SIMILARITY="0.40"
RAG_CONFIDENCE_GATE_ENABLED="true"
RAG_MIN_EVIDENCE_VECTOR_SIMILARITY="0.60"
RAG_MIN_EVIDENCE_KEYWORD_SIMILARITY="0.40"
RAG_MIN_EVIDENCE_LEXICAL_COVERAGE="0.15"
RAG_MIN_EVIDENCE_DISTINCTIVE_COVERAGE="0.20"
RAG_MIN_EVIDENCE_DISTINCTIVE_SPAN_COUNT="1"
RAG_MIN_EVIDENCE_TOPIC_ANCHOR_COVERAGE="1"
RAG_REQUIRE_EVIDENCE_CHANNEL_AGREEMENT="false"
```

| 指标 | 关闭拒答门槛 | 原候选（专题锚点关闭） | 推荐候选（专题锚点开启） |
| --- | ---: | ---: | ---: |
| 核心 Recall@5 | 32/36（88.9%） | 31/36（86.1%） | 31/36（86.1%） |
| 无答案正确拒答 | 3/25（12.0%） | 22/25（88.0%） | 25/25（100%） |
| 严格切片级标签命中密度 | — | 37/190（19.5%） | 37/175（21.1%） |

专题锚点仅影响“是否将候选视为足够资料”，不改变候选召回或排序。它拒绝了原先由一般民法条文错误支撑的商标许可、专利侵权及海上运输问题，且没有导致额外的正例拒答。该候选在开发集上达到预验收线（无答案至少 80%、Recall@5 相比基线下降不超过 5 个百分点），但**仍未获得独立验收**：已消耗的旧 holdout 不能重跑或用于选择，应建立新的、未参与本轮补题和调参的 holdout 后再决定是否写入生产 `.env`。

## 第二份独立 Holdout 验收（v2.4 冻结配置，未通过）

- 数据集：`real-buy-sale-contract-v2.4-final-holdout`，仅含新题，15 题：9 个正例、6 个无答案题；隔离与人工审核见 [final-holdout-v2.4-review.md](./final-holdout-v2.4-review.md)。
- 运行报告：[retrieval-holdout-v2.4-final-frozen-config.json](../data/retrieval-evaluation/reports/retrieval-holdout-v2.4-final-frozen-config.json)。
- 运行一次，冻结使用上一节列出的完整 v2.4 配置：重排、Top-5、候选池 10、RRF 100，以及专题锚点覆盖 1；运行时报告已记录该配置。

| 指标 | 独立结果 | 验收判断 |
| --- | ---: | --- |
| 核心 Recall@5 | 9/9（100%） | 正例召回通过 |
| 法条精确命中 | 5/5（100%） | 仅适用于 5 道法条题 |
| 无答案正确拒答 | 1/6（16.7%） | **未通过** |
| 严格切片级标签命中密度 | 9/65（13.8%） | 仅作标签覆盖诊断 |
| 总耗时 P50 / P95 | 661 ms / 2814 ms | 记录性能，不作为通过依据 |

5 道被错误接受的无答案题涉及著作权登记、基本养老金、食品生产许可、药品注册和排污许可；只有工伤认定期限被正确拒答。这说明专题锚点可以处理已被开发集覆盖的专项限定词，但不能证明对未收录的新领域也有拒答泛化能力。

结论：第二份独立 holdout 也**未通过**，不得启用拒答门槛或把候选环境变量写入生产 `.env`。该 holdout 同样已消耗，后续任何优化不得依据其结果选择规则或阈值；若继续改进，只能回到开发集，并在最终形成新候选后建立第三份全新 holdout。

## 通用证据支持度核验：节流开发集校准（未通过）

- 运行报告：[retrieval-development-v2.4-evidence-verifier-throttled.json](../data/retrieval-evaluation/reports/retrieval-development-v2.4-evidence-verifier-throttled.json)。
- 仅使用 v2.4 的 61 道开发题（36 个正例、25 个无答案题）；两份已消耗的 holdout 均未读取。
- 检索配置冻结为 v2.4 的专题锚点候选；核验器每题最多接收 3 个候选片段，题间节流 3,500 ms。该运行的检索阶段无失败、无降级，因而不是上一轮外部服务不可用造成的假象。

| 指标 | 结果 | 解读 |
| --- | ---: | --- |
| 核验请求数 | 61 | 每个开发题一次 |
| 可解析核验结论 | 57/61（93.4%） | 仍有 4 次 `indeterminate`，不能计为真实拒答 |
| 已解析正例被支持 | 25/32（78.1%） | 7 个正例被核验器拒绝 |
| 无答案被核验器拒绝 | 25/25（100%） | 仅说明本开发集的无答案区分成功 |
| 运行时有效 Recall@5 | 25/36（69.4%） | `indeterminate` 与 `insufficient-evidence` 都会失败关闭；相对既有 v2.4 门槛的 31/36 明显下降 |
| 总耗时 P50 / P95 | 3,178 ms / 6,268 ms | 已包含核验调用，不包含题间人为节流 |

被拒绝的正例中，5 道为合同模板定位题，候选虽来自正确合同但没有取到所问的具体条款；另有《民法典》第 599、606 条等题，正确文档已进入候选但正确条文片段未进入前 3 个核验输入。这些主要暴露的是**上游召回/候选截断不足**，不能通过放宽核验提示词来正确修复。另有 4 次 `invalid-model-response` 或 `verifier-unavailable`，按失败关闭策略被拒答，但不属于模型质量结论。

结论：首版通用核验层已完成可用性校准和失败归因，但当前候选数、候选质量与结构化响应可靠性不足，**不满足启用条件**；不得写入生产 `.env`，也不能消耗新的 holdout。后续应先在开发集改进“正确条文/合同条款进入前 3 个核验候选”与结构化输出稳健性，再以全新的 holdout 验收。

## 核验候选窗口复测（v2.4 开发集，仍未通过）

- 运行报告：[retrieval-development-v2.4-evidence-verifier-coverage-window.json](../data/retrieval-evaluation/reports/retrieval-development-v2.4-evidence-verifier-coverage-window.json)。
- 与上一节保持相同的 61 道开发题、冻结检索门槛、每题至多 3 条外发片段和 3,500 ms 节流；仅将核验输入从最终排序前三条改为“已授权前 10 条中的本地特征覆盖选择”。两份已消耗 holdout 均未读取。

| 指标 | 原始前三条 | 候选窗口选择 | 变化 |
| --- | ---: | ---: | ---: |
| 运行时有效 Recall@5 | 25/36（69.4%） | 26/36（72.2%） | +1 题 |
| 可解析正例被支持 | 25/32（78.1%） | 28/32（87.5%） | +3 题 |
| 无答案被拒绝 | 25/25（100%） | 25/25（100%） | 无退化 |
| `indeterminate` | 4/61 | 4/61 | 无改善 |
| 检索失败 / 降级 | 0 / 0 | 0 / 0 | 无变化 |

新增被正确支持的题包括《民法典》第 606 条的单证资料交付问题，以及两道此前只取到合同概览的模板定位题。这证明候选窗口选择修复了“精确条款已进入候选池却没有送去核验”的缺口。

但仍有 8 道正例未能通过：其中 `cc-509`、`cc-599` 及两道合同模板题的前 10 条仍不足以完整支持问题；另有 4 道为 `verifier-unavailable` 或 `invalid-model-response`。因此本轮仅证明该局部改动有效，**仍不满足生产启用或新 holdout 验收条件**。后续应优先处理结构化核验响应的稳健性，并以逐题归因决定是否值得扩展上游检索窗口；不得仅靠继续扩大窗口或继续调用外部模型。
