## ADDED Requirements

### Requirement: 指定文档的全文核查
系统 SHALL 提供仅服务端调用的全文核查服务。服务 MUST 以已授权的 `documentId` 为唯一范围，读取该文档与当前 normalized content hash 匹配的活动切片集，并按源顺序扫描全部切片；服务 MUST NOT 使用向量 Top-K 召回替代全文扫描。

#### Scenario: 完整扫描当前活动切片
- **WHEN** 用户对其可访问且已生成活动切片的文档发起全文核查
- **THEN** 系统扫描该活动切片集的全部切片，并返回相同的 `scannedChunks` 与 `totalChunks` 数量

#### Scenario: 忽略历史切片版本
- **WHEN** 文档存在 superseded 切片集
- **THEN** 系统不得将历史切片或历史 findings 混入当前核查结果

#### Scenario: 拒绝无权文档
- **WHEN** 用户对无访问权限的 documentId 发起全文核查
- **THEN** 系统在读取切片前拒绝请求，且不返回任何文档内容或 findings

### Requirement: 可追溯的全文核查发现项
系统 SHALL 将结构化文档发现项以统一格式返回。每项 MUST 包含 finding type、文档和切片标识、条款或章节定位、可用页码、可显示原文摘录与派生元数据；系统 MUST 区分“未发现已识别字段”和“未完成全文扫描”。

#### Scenario: 返回合同未填写字段
- **WHEN** 合同活动切片的 locator 包含已验证的模板占位字段
- **THEN** 系统返回 `unfilled_field` finding，保留占位类型、标签、原文摘录与定位信息

#### Scenario: 没有已识别字段
- **WHEN** 全部活动切片扫描完成但不存在支持的 finding
- **THEN** 系统返回空 findings 与相等的扫描计数，且不得声称该文档没有任何人工可见空白

### Requirement: 文档详情中的全文核查入口与覆盖度展示
系统 SHALL 在用户有权访问的文档详情中提供全文核查入口。客户端 MUST 仅提交当前已选择文档的可信 ID；结果视图 MUST 展示 findings、定位和“已扫描 X/X 个活动切片”。

#### Scenario: 用户从文档详情发起核查
- **WHEN** 用户在已授权文档详情选择“核查待填写字段”
- **THEN** 客户端提交该页面文档 ID，结果不依赖模型猜测文件标题

#### Scenario: 显示核查覆盖度
- **WHEN** 全文核查成功返回
- **THEN** 页面展示扫描计数及每个 finding 的条款、页码或其它可用来源定位
