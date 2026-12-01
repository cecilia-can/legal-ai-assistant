# 官方法律检索：测试集与失败记录

本文档定义 Change 2.7 的可重复验证集。测试数据只使用虚构的接口响应或公开法律标题；不在仓库中保存用户提问全文、私有知识库正文或真实下载文件。

| 场景 | 输入/模拟条件 | 预期 |
| --- | --- | --- |
| 现行法规 | `劳动合同法试用期`，返回有效且含正文的国家法律法规数据库条目 | 规范化为 `official` 来源，含标题、机关、日期、效力、受限摘录和本地预览地址 |
| 法规更新 | 同一标题返回不同效力或发布日期 | 以来源响应字段展示；字段缺失时为“未知”，不推断现行状态 |
| 无结果 | 空 `rows`、仅地方性法规或详情缺正文 | 返回空来源与 `empty`，不向模型/客户端发送标题型伪依据 |
| 来源可追溯 | 生成成功的官方结果 | `sources` SSE 事件含 `kind: official`、稳定 `sourceId` 与本地安全预览链接 |
| 来源故障 | 搜索请求中止、非 2xx、非法结构 | 返回 `timeout`、`upstream-error` 或 `invalid-result`；不生成官方来源 |
| 白名单 | 非 HTTPS、非 `flk.npc.gov.cn` 或非 `/law-search/` 路径 | 拒绝 URL，禁止进入模型上下文或前端 |
| 隐私观测 | 任意检索 | 日志仅含来源标识、结果数、耗时、原因码；不得包含问题全文或私有正文 |

## 失败记录格式

发生外部来源异常时，以如下字段记录，不写入检索词、Cookie、授权头或文档正文：

```json
{
  "event": "official_law_search",
  "source": "npc-flk",
  "resultCount": 0,
  "durationMs": 8000,
  "reason": "timeout"
}
```

`reason` 仅允许：`disabled`、`empty`、`timeout`、`upstream-error`、`invalid-result`。排障时另记录部署环境、发生时间与 HTTP 状态（如可安全取得），但不扩展为原始请求或响应归档。

## 外部依赖边界

- 首个适配器依赖国家法律法规数据库的当前搜索与详情接口，页面或接口变化、限流、网络策略均可能导致降级。
- 在线“查看原件”通过本项目的受控代理预览，不把上游 API JSON 或未校验 URL 直接暴露给浏览器。
- 自动化测试不访问公网；外网连通性需在启用开关的部署环境进行单独冒烟验证。

## 2026-12-01 本地验证记录（已复跑）

| 命令 | 结果 | 说明 |
| --- | --- | --- |
| `git diff --check` | 通过 | 未发现空白符错误。 |
| `npx vitest run lib/official-law/search.test.ts --environment jsdom --pool=forks --maxWorkers=1 --minWorkers=1 --reporter=verbose` | 通过 | 6/6 通过，覆盖白名单、禁用开关、规范化、地方性过滤、无正文和超时。 |
| `npx vitest run app/api/chat/route.test.ts --environment jsdom --pool=forks --maxWorkers=1 --minWorkers=1 --reporter=verbose` | 通过 | 17/17 通过，覆盖一次查询、无查询、失败回退、SSE 来源及既有 RAG/记忆流程。 |
| `npx tsc --noEmit --incremental false --pretty false --diagnostics` | 通过 | 总耗时约 30 秒；同时修复了 3 处测试类型错误。 |
| `npm run lint` | 通过（有警告） | 0 errors、6 warnings；均为 `lib/stores/chatStore.ts` 的既有未使用变量，不阻断 lint。 |
| `npm run build` | 通过 | Next.js 16.2.9 生产构建、TypeScript、页面数据收集及构建追踪均完成。 |

本次新增自动化覆盖已写入 `lib/official-law/search.test.ts` 与 `app/api/chat/route.test.ts`。初次验证时因把长耗时 lint 与测试串联执行而误判为卡住；拆分命令并显式指定单 worker 后，已取得上述完整结果。
