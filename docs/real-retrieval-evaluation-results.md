# 第一轮真实资料检索评测结果

## 范围与口径

- 数据集：`real-buy-sale-contract-draft-v1`，25 题（23 个有核心依据的正例、2 个无答案题）。
- 语料：运行时 17 个活动切片集；Embedding 为 `text-embedding-v4`（1536 维）。
- 核心 Recall@K 只按 `expected` 计算；`supplementalExpected` 只计入补充依据命中率和来源准确率。
- 本报告只评价检索命中，不评价生成回答的法律正确性。

## 正式结果

| 模式 | Top-1 核心 Recall | Top-3 核心 Recall | Top-5 核心 Recall | Top-5 P50 / P95 | 说明 |
| --- | --- | --- | --- | --- | --- |
| 向量 | 9/23（39.1%） | 18/23（78.3%） | 19/23（82.6%） | 303 / 783 ms | 基线 |
| 混合 | 4/23（17.4%） | 14/23（60.9%） | 17/23（73.9%） | 807 / 2219 ms | 当前关键词候选损害排序 |
| 重排 | 11/23（47.8%） | 16/23（69.6%） | 20/23（87.0%） | 811 / 1698 ms | 当前最佳 Top-5 召回 |

重排 Top-5 的分组核心召回为：法规 10/12（83.3%）、案例 6/6（100%）、合同模板 4/5（80%）。补充依据命中为 3/5；两个无答案题均未正确拒答（0/2）。

## 结论

1. 当前 RAG **不能**被表述为“召回率、精确率都很高”。首轮真实资料集上的最佳核心 Recall@5 是 87.0%，而 Top-1 只有 47.8%。
2. 本地重排对案例尤其有效，并把 Top-5 核心召回从向量基线的 82.6% 提升至 87.0%；但它增加约 0.5 秒的 P50 延迟。
3. 当前混合检索不应启用为默认生产模式。虽然关键词通道已恢复，它会召回大量不相关的劳动合同切片，导致 Top-5 核心召回低于纯向量检索。
4. 无答案处理尚未达标：两个题目都被相近词误召回，说明还需要阈值/拒答策略，而不是把“有检索结果”直接交给模型回答。

## Top-5 未命中核心依据

| 模式 | 未命中题目 |
| --- | --- |
| 向量 | `cc-563-termination`、`cc-610-delivery`、`cc-611-delivery-place`、`case-guiyang-payment-place` |
| 混合 | `cc-563-termination`、`cc-585-liquidated-damages`、`cc-610-delivery`、`cc-611-delivery-place`、`case-guiyang-payment-place`、`template-presale-payment` |
| 重排 | `cc-610-delivery`、`cc-611-delivery-place`、`template-presale-payment` |

## 报告文件与运行记录

- 向量：`data/retrieval-evaluation/reports/real-buy-sale-contract-v1/vector-top1.json`、`vector-top3.json`、`vector-top5.json`。
- 正式混合/重排（关键词迁移后）：`data/retrieval-evaluation/reports/real-buy-sale-contract-v1-keyword-enabled/`。
- `data/retrieval-evaluation/reports/real-buy-sale-contract-v1/` 中的 `hybrid-*` 与 `rerank-*` 是迁移前的降级诊断记录：全部标有“关键词检索不可用”，不参与上表比较。

## 下一步

先针对 3 个重排 Top-5 未命中题做逐题诊断：核查查询改写、切片结构路径和重排特征；随后单独优化关键词候选质量与无答案阈值。调整后用同一评测集重新运行，避免只凭局部示例判断改进。

## 开发集批量调参（v2，2026-11-26）

对 `real-buy-sale-contract-v2` 的开发集运行了 39 次单次候选采集，并在本地重放 81 组候选池、关键词最低分、RRF 常数和重排权重组合。完整运行记录见 [`retrieval-tuning-development.json`](../data/retrieval-evaluation/reports/retrieval-tuning-development.json)。

按照“无答案准确率优先、再看核心 Recall@5”的固定规则，结果最高的是：候选池 10、关键词最低分 0.4、RRF=100、平衡权重。它的核心 Recall@5 为 26/34（76.5%），无答案准确率为 2/5（40%），来源准确率为 30/177（16.9%），P50/P95 为 808/2200 ms。所有 81 组的无答案准确率均只有 20% 或 40%，因此该结果**不构成生产参数推荐**，也不应写入默认服务配置。

这次调参表明仅调整候选池、关键词阈值、RRF 与现有重排权重，不能解决“检索到不可靠资料时应拒答”的核心问题。下一步应设计并评测显式置信度/拒答门槛；参数方案确定后，才可用从未参与调参的 `holdout` 分组进行一次最终验收。

拒答门槛实现与开发集校准结果见 [retrieval-confidence-gate-calibration.md](./retrieval-confidence-gate-calibration.md)。当前候选是向量证据至少 0.60、关键词证据至少 0.40、不强制双通道一致；它将无答案准确率提高至 3/5（60%），并保持开发集核心 Recall@5 为 26/34（76.5%）。5 个无答案题的样本仍不足以支持生产启用，必须先运行保留测试集。
