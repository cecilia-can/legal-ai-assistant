## Purpose

Define server-only, allowlisted retrieval of official Chinese laws and regulations, together with source normalization and safe failure handling.

## Requirements

### Requirement: 官方法律资料检索受来源白名单约束
系统 SHALL 提供仅由服务端调用的 `searchOfficialLaw` 能力。该能力 MUST 只查询已配置且已验证的官方来源适配器，并将结果规范化为标题、发布机关、官方链接、正文摘录、发布日期和效力相关信息；缺失字段 MUST 显式标记为未知，不得臆造。系统 MUST 在结果进入模型上下文或客户端之前校验链接符合来源白名单。

#### Scenario: 返回已验证的官方资料
- **WHEN** 受支持的官方来源返回包含有效标题和白名单链接的法律资料
- **THEN** 系统返回规范化资料条目及可追溯的来源标识

#### Scenario: 非白名单来源被拒绝
- **WHEN** 适配器返回的链接不符合配置的协议、主机名或路径规则
- **THEN** 系统丢弃该结果、记录来源校验失败原因，且不得将该链接或摘录提供给模型或客户端

### Requirement: 官方检索具有受限输入、结果和失败边界
系统 MUST 限制检索词长度、单次返回条数和单条摘录长度，并为每次检索设置超时。系统 MUST 记录不包含用户问题全文和私有资料正文的来源标识、结果数量、耗时和失败原因码。

#### Scenario: 上游检索超时
- **WHEN** 官方来源在配置的工具时限内未返回结果
- **THEN** 系统终止该来源请求，返回可辨识的超时结果且不伪造资料

#### Scenario: 无官方结果
- **WHEN** 所有启用的官方来源均未找到可校验的资料
- **THEN** 系统返回空结果状态，并记录无结果而不是将开放网页内容作为来源
