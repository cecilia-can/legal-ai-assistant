## ADDED Requirements

### Requirement: 受约束的任务计划
系统 SHALL 在服务端定义可判别的 TaskPlan 类型，至少包含 `qa_retrieval`、`document_full_audit` 与 `document_vs_law_comparison`。计划 MUST 由受校验数据构成，并明确资料范围与所需输入；模型输出不能直接作为执行参数。

#### Scenario: 构造全文核查计划
- **WHEN** 用户从已授权文档详情请求待填写字段核查
- **THEN** 服务端构造带该 documentId 与 audit type 的 `document_full_audit` 计划并执行相应服务

#### Scenario: 拒绝模型伪造的文档范围
- **WHEN** 意图模型或客户端提供未经服务端验证的文档 ID、权限结论或任意工具参数
- **THEN** 系统不得据此读取文档，必须使用已验证的选择上下文或返回澄清

### Requirement: 普通问答与全文核查的执行边界
系统 SHALL 将普通问答的有限检索与全文核查分离。`qa_retrieval` 可使用受限 Top-K RAG；`document_full_audit` MUST 扫描指定文档的全部当前活动切片。

#### Scenario: 处理全量待填写项请求
- **WHEN** 已形成 `document_full_audit` 计划
- **THEN** 系统不得以“只召回少数资料”为理由声明文档内容不完整
