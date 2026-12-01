## ADDED Requirements

### Requirement: 当前切片的派生字段可用于全文核查
系统 MUST 允许已授权全文核查服务读取当前活动切片 locator 中的派生模板字段。支持的字段类型 MUST 包含 `underline`、`ellipsis`、`fill_line`、`empty_table_cell` 和 `semantic_blank`。

#### Scenario: 读取语义空位字段
- **WHEN** 当前合同切片记录 `semantic_blank` 模板字段
- **THEN** 全文核查与 RAG 来源转换均将其识别为可追溯的未填写字段，而不是忽略该元数据
