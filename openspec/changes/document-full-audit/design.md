## Context

现有 RAG 使用向量/关键词召回 Top-K 切片，适合局部问答，却不能支持“列出一份文档所有待填写项”这类需要完整覆盖范围的请求。文档、活动切片、租户边界和占位字段元数据已经存在；缺少的是以指定文档为范围的执行服务、统一 findings 和受控任务类型。

## Goals / Non-Goals

**Goals:**

- 让用户从其可访问的知识库文档详情中显式选择全文核查。
- 服务端按 `documentId`、当前 normalized hash 和活动 chunk set 扫描完整文档，返回覆盖度和可定位 findings。
- 使用与文档类别解耦的 finding 协议；合同的未填写字段为首个实现。
- 将任务计划表示为受校验的服务端类型，允许聊天、合同审查和 Agent 复用同一个执行入口。

**Non-Goals:**

- 不实现 Agent、多步规划、网页搜索或模型自主选择文档。
- 不修改原件、不重新解析文档、不自动填写字段，也不在本 Change 生成正式合同审查报告。
- 不承诺通用语言模型能够识别每一种未知文档格式的业务风险；无规则时只输出已验证的结构性发现。

## Decisions

### 1. 以文档详情操作传递可信 documentId，而非解析聊天中的标题

文档详情页已经天然具备知识库和文档上下文。全文核查 API 由该页面调用，并在服务端复用现有 `requireDocument` 权限校验。聊天中的文件标题不作为授权或选择依据；未来聊天若需要调用该能力，必须先取得用户选择的 documentId。

这比用正则或模型从自然语言猜标题可靠，避免同名文档、跨库扫描及越权风险。

### 2. 全文核查独立于 RAG Top-K

新服务只读取 `Document.normalizedContentHash` 对应的活动 `DocumentChunkSet`，按 ordinal 顺序扫描全部切片；不读取 superseded set，也不依赖 Embedding 是否成功。响应携带 `scannedChunks` 与 `totalChunks`，两者相等才可声明完成核查。

这避免向量召回遗漏，也让解析/切片成功但向量化失败的文档仍可进行结构性核查。

### 3. Findings 是统一的受控数据，不由模型创造

服务端输出 `DocumentFinding`：`type`、`label`、`documentId`、`chunkId`、`sectionPath`、页码、摘录与原始 locator 元数据。首个 type 是 `unfilled_field`，从切片的 `templatePlaceholders` 得出，包含 underline、ellipsis、fill_line、empty_table_cell 和 semantic_blank。

模型可在后续消费 findings 生成说明，但不得增加、删除或填写事实发现。这样合同、制度、发票或案例可以增加规则集而无需改变调用方。

### 4. TaskPlan 只表示受限任务与输入

定义 `qa_retrieval`、`document_full_audit` 和 `document_vs_law_comparison` 的判别联合类型。TaskPlan 在服务端构造和验证；当前 UI 直接构造全文核查计划。意图模型未来只能建议任务类型，不能提供 documentId、权限结论或任意工具参数。

这既保留当前单步编排的确定性，也为 Phase 4 把多个 TaskPlan 串成 Agent 执行图保留接口。

### 5. 首期结果不写入新的审查表

全文核查可同步读取最多受限数量的活动切片，并返回 JSON 给文档详情页。合同审查的持久化 run、人工批注、版本比对和报告属于 Phase 3；现在不为尚未确定的工作流提前增加数据表。

## Risks / Trade-offs

- [极大的文档导致响应或 UI 过长] → 设置扫描和 findings 上限；超限时返回完整覆盖状态与分页/摘要标志，后续使用异步审查任务。
- [旧切片未保存占位 metadata] → 结果明确显示为零个已识别 findings，不把它解释为“没有空白”；用户可重新规范化/切片。
- [语义空位规则误报] → 仅将规范化阶段已验证的规则结果纳入 findings，保留原始摘录和派生类型供人工复核。
- [同一文档重处理期间状态切换] → 查询同时限定活动 set 与 normalized hash，避免混合版本。

## Migration Plan

1. 新增纯读取 audit service 和类型，覆盖权限、活动版本、全部扫描与空结果测试。
2. 增加受保护 API 和文档详情 UI；发布时不改既有聊天行为。
3. 合同模板试运行，核对 `scannedChunks/totalChunks` 与 locator。
4. 后续聊天与 Phase 3 仅复用服务，不迁移历史消息或文档数据。

回滚时删除 UI 入口和 API 路由；现有文档、切片与 RAG 不受影响。
