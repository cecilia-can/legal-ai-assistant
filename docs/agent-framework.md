# 案件 Agent 基础框架（Change 4.1）

本阶段交付案件与材料关联、受控任务计划和可查询的运行记录。当前注册的 `inspect-material` 工具只核验材料是否可访问且已完成处理；事实提取、法律/案例检索和报告生成属于后续 Change 4.2–4.5。现阶段的材料分析并非全文核查，不能声称已覆盖整份文档。音频与图片直接上传不在本阶段支持范围。

## API

所有接口要求登录，返回项目统一 JSON 响应。写请求采用既有的同源检查。

1. `POST /api/cases`：JSON `{ "title": "案件标题", "summary": "可选案情" }`，创建当前用户私有案件。
2. `GET /api/cases/{caseId}`：获取本人案件概要。
3. `POST /api/cases/{caseId}/materials`：JSON `{ "documentId": "..." }` 关联已就绪、可访问的知识库文档；或以 `multipart/form-data` 的单个 `file` 字段上传现有支持格式并排队解析。
4. `GET /api/cases/{caseId}/materials`：查看材料处理状态。`ready` 才能进入运行；解析失败时返回可操作的提示，不透出内部文件路径。
5. `POST /api/cases/{caseId}/runs`：JSON `{ "requestKey": "本次请求唯一键", "materialIds": ["已关联文档 ID"] }`，创建或获取幂等运行。首版至多选择 8 份材料。
6. `GET /api/cases/{caseId}/runs/{runId}`：查询运行及各步骤状态。
7. `POST /api/cases/{caseId}/runs/{runId}`：JSON `{ "action": "advance" | "resume" | "cancel" }`；`advance` 推进一个步骤，后续工作器或界面可重复调用直到结束。

服务端重新验证案件归属、材料关联及知识库权限。计划和工具参数由服务端构造，客户端不得指定工具名或越权文档。单次运行有步骤数、工具调用次数、总耗时及模型预算上限；状态与失败码持久化以支持恢复。

## 部署与验证

新增 Prisma 增量迁移 `20261202090000_agent_framework`，只创建新表和索引，不更改现有聊天或知识库行。部署前审查数据库目标，之后按环境流程应用迁移并运行 `npx prisma generate`。可用 `npx vitest run lib/agent` 验证计划、权限、工具边界与运行状态，使用 `npx tsx scripts/verify-agent-framework.ts` 在本地数据库执行隔离的端到端验收。验收脚本会为本次运行创建临时用户及专用文件目录，并在结束时清理。
