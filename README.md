# Sunny’s Space

个人博客使用 Astro、Cloudflare Workers、D1 和 Drizzle ORM。文章、首页、归档、RSS 和站点地图在请求时读取 D1。站主在 `/admin` 写作、预览、发布和管理历史版本。

## 本地开发

需要 Node.js 22.23.4+ 和 pnpm。

```sh
pnpm install
pnpm db:local
pnpm dev
```

电脑可打开 `http://localhost:4321/admin`，手机或平板可打开开发服务在终端显示的局域网地址，再进入 `/admin`。能访问开发服务的设备都可以免登录使用后台，请在信任的网络上开启开发服务。构建后的 Worker 通过 Pocket ID 的 OIDC 登录验证站主。新建本地数据库只包含表结构，内容可在后台新建。

## 数据库迁移

`0000_init.sql` 是新数据库的迁移基线，包含表、索引与触发器。修改 `src/db/schema.ts` 后，运行 `pnpm db:generate --name <迁移名>` 生成增量 SQL，审查后用 Wrangler 应用。不要修改已经应用的迁移，也不要把基线直接应用到旧版数据库。

文章、草稿与组件保存在 D1，不提交到 Git。恢复内容时使用私有备份。已有数据库升级前先备份并暂停后台和 Agent 写入，再应用增量迁移并发布新版 Worker。

## 接入 Agent

在写作后台打开「管理令牌」（`/admin/tokens`），输入 Agent 标识并生成 Bearer Token。原文只在创建时显示一次。现有令牌同样可以接入两套入口，能读全站的公开版本、未发布稿件和组件源码，也能修改站主写的草稿。请只把令牌交给你信任的 Agent。吊销会立即停止该令牌后续访问，已保存的内容保留。

### MCP

使用 Streamable HTTP 连接 `https://bytespark.me/mcp`，并通过客户端的密钥配置设置 `Authorization` 请求头。以下示例适用于使用 `mcpServers` 配置和自定义请求头的客户端，`<Agent 令牌>` 替换为实际令牌。

```json
{
  "mcpServers": {
    "bytespark-blog": {
      "type": "http",
      "url": "https://bytespark.me/mcp",
      "headers": { "Authorization": "Bearer <Agent 令牌>" }
    }
  }
}
```

用 `list_articles` 找到笔记，再用 `get_article` 读取。设置 `view: "published"` 读取线上版本，省略则读最新草稿。设置 `includeWidgets: true` 会同时返回引用组件的 TSX、CSS 和调用参数。审阅原文后，可使用 `update_draft` 按 `draftVersion` 保存修订，再到 `/admin` 预览和发布。

用 `create_widget` 保存新演示，用 `update_widget` 按 `get_widget` 返回的 `etag` 更新现有演示。组件共用单一版本，更新会立即反映在所有引用它的公开文章里。用 `usedBy` 核对影响范围。组件输入会经过服务端 TSX 静态编译校验。

### REST

将 [OpenAPI 文档](public/openapi.yaml)导入 Agent 客户端，并设置 `Authorization: Bearer <Agent 令牌>`。常用操作如下。

| 操作 | 请求 |
| --- | --- |
| 查找笔记 | `GET /api/v1/drafts`，支持 `status`、`tag`、`q`、`limit`、`offset` |
| 读取笔记和组件 | `GET /api/v1/articles/{slug}?view=published&include=widgets`，也可用 `GET /api/v1/drafts/{id}` |
| 新建草稿 | `POST /api/v1/drafts`，同一次提交重试要复用原 `Idempotency-Key` 和正文 |
| 保存文章修订 | `PATCH /api/v1/drafts/{id}`，提交完整稿件并在 `If-Match` 传入最新草稿的 ETag |
| 管理组件源码 | `GET` 或 `POST /api/v1/widgets`，`GET` 或 `PUT /api/v1/widgets/{slug}`，更新时在 `If-Match` 传入最新组件的 ETag |

```sh
curl http://127.0.0.1:4321/api/v1/drafts \
  -H "Authorization: Bearer $BLOG_DRAFT_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: my-article-1' \
  --data '{"slug":"my-article","title":"我的文章","markdown":"这里是我写好的正文。"}'
```

发稿时，站主在 `/admin` 打开草稿，查看预览后点击发布。公开版本在下一次请求中可见。正文支持表格、代码块、数学公式，以及原生 SSR 折叠块（以 `> [!details: 标题]` 开头的引用块）。插入视频可用 `[!video: 视频说明](<https://example.com/video.mp4>)`，单独成段。学习笔记写作与组件选型指南公开托管于 [public/skills/learning-notes.md](public/skills/learning-notes.md)（线上 `/skills/learning-notes.md`）。

后台文章编辑器和组件工作台通过 Astro 的 `client:only="react"` 在浏览器中加载，需要启用 JavaScript。文章编辑器使用 Tiptap，工作台使用 Monaco，两处的交互组件预览都在沙箱 iframe 中运行。Astro 仍负责鉴权、读取初始数据和处理表单提交。

## 插入交互组件

首次部署组件运行器和 D1 迁移后，在 `/admin/widgets` 新建组件，粘贴单文件 TSX 和可选 CSS，保存后即可预览。组件可使用 React、Hooks 以及默认或命名函数导出。不支持其他 npm 依赖或本地模块；样式请单独填入 CSS。新增或修改组件不需要提交 Git 或重新部署。

在 Markdown 正文中单独成段引用，前后各留一个空行。查询参数以字符串传给组件，`export` 用于选择命名导出：

```markdown
[!widget](example)

[!widget: 逐步观察合并顺序](bpe-demo?export=BpeEncodingDemo&text=ABCD)
```

文章正文、目录、代码块和数学公式仍由服务端渲染。只有组件在靠近视口时于隔离 iframe 内编译并运行；普通文章不查询组件表，也不加载 React 运行器。

只允许站主保存可信代码。公开文章所引用的组件源码可被读者查看，不要包含密钥。iframe 采用独立来源和专用 CSP 限制网络请求与外部资源，不是面向公众的代码执行平台，也不保证限制组件的 CPU 占用或自身页面导航。保存或删除组件会影响所有引用它的文章。

## Cloudflare 发布

1. 为预发布和生产分别创建 D1 数据库，用各自的 ID 配置 `wrangler.jsonc` 的 `DB` 绑定。首次预发布使用独立 Worker 和测试域名，在该部署的配置中填写对应路由。
2. 在 Pocket ID 的 **Administration → Clients** 中为两个环境分别创建 **Confidential** 客户端，回调地址填各自的 `https://<博客域名>/auth/callback`。为 Worker 设置 `OIDC_ISSUER`（Pocket ID 的 Discovery URL 去掉末尾的 `/.well-known/openid-configuration`）、`OIDC_CLIENT_ID`、`OIDC_CLIENT_SECRET`、`OIDC_OWNER_EMAIL`（站主在 Pocket ID 中的已验证邮箱）和 `AUTH_SECRET`（至少 32 字符的随机串，用于签名登录 Cookie）。可用 `pnpm exec wrangler secret put <名称>` 或仪表板配置。站主登录时需授权邮箱，Pocket ID 签发的 ID Token 必须包含 `email_verified: true`。
3. 在 Cloudflare Workers Builds 中，构建命令填 `pnpm build`，生产部署命令填 `pnpm deploy`。部署会自动应用尚未执行的 D1 迁移，成功后才部署 Worker；构建令牌需具备 `D1: Edit` 权限。手动部署也按这个顺序运行。若需为新库恢复现有内容，用 `pnpm exec wrangler d1 execute DB --remote --file <私有备份.sql>` 手动导入，不要提交备份。
4. 在预发布核对文章数量、旧链接、RSS、手机布局，以及从 Agent 草稿到站主发布的完整流程。生产域名使用的配置保留原 `bytespark.me` 路由。切换前保留旧 Worker 版本和 D1 备份。

`pnpm check` 检查 Astro 类型，`pnpm test` 验证初始库上的 Markdown 渲染、幂等重试、版本冲突、发布记录和恢复。
