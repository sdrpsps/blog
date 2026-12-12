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

### 旧站一次性升级到 0003

空库直接执行迁移。已有内容的库先停写并备份，确认构建正常。用私有导出在内存中演练，脚本会检查所有修订、引用、编译、发布事件、外键与指针。BPE 旧导出从已核对的历史样例还原。下面示例用于本地。暂存 SQL 也含私有内容，不能提交。

```sh
mkdir -p .wrangler/backups
pnpm exec wrangler d1 export DB --local --output .wrangler/backups/before.sql
node scripts/migrate-components.mjs .wrangler/backups/before.sql .wrangler/backups/stage.sql
pnpm exec wrangler d1 execute DB --local --file .wrangler/backups/stage.sql
pnpm exec wrangler d1 migrations apply DB --local
```

迁移会核对暂存数据与原库。若核对失败，请重新备份和演练。旧后台页面请重新载入再编辑。回滚需同时恢复备份和旧 Worker。

**生产首次升级**须安排维护窗口，暂停写入，保留旧 Worker 版本，先构建并上传待切换的版本。脚本生成的专用配置只包含 0002，应用后保留旧表，待新 Worker 验证通过再用默认配置应用 0003。后续正常发布沿用 `pnpm deploy`。

```sh
pnpm build
pnpm exec wrangler versions upload --keep-vars
# 将上传回执里的版本号赋给 VERSION_ID，切换前确认没有其他新部署。
pnpm exec wrangler d1 export DB --remote --output .wrangler/backups/live-before.sql
node scripts/migrate-components.mjs .wrangler/backups/live-before.sql .wrangler/backups/live-stage.sql
pnpm exec wrangler d1 execute DB --remote --file .wrangler/backups/live-stage.sql
pnpm exec wrangler d1 migrations apply DB --remote --config .wrangler/backups/live-stage/wrangler.json
pnpm exec wrangler versions deploy "${VERSION_ID:?}@100%"
# 核对正文、交互、历史版本与新接口通过后才执行清理。
pnpm db:remote
```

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

用 `list_articles` 找到笔记，再用 `get_article` 读取。设置 `view: "published"` 读取线上版本，省略则读最新草稿。一次读取即可得到包含 TSX 和 CSS 的完整 Markdown 与 `diagnostics`。先读 `blog://guide/writing`、`blog://guide/react-components` 和[完整写作指南](public/skills/learning-notes.md)。

**仅要求审核时只读**，给出问题位置、依据和建议，不改稿、不保存、不发布。明确要求修改时，重新读取最新草稿，保护未发布改动，传 `expectedVersion = draftVersion` 给 `update_draft`。修改 `markdown` 时提交含所有文末定义的全文。新稿使用 `create_draft`。由站主决定发布。

### REST

将 [OpenAPI 文档](public/openapi.yaml)导入 Agent 客户端，并设置 `Authorization: Bearer <Agent 令牌>`。常用操作如下。

| 操作 | 请求 |
| --- | --- |
| 查找笔记 | `GET /api/v1/drafts`，支持 `status`、`tag`、`q`、`limit`、`offset` |
| 读取笔记和组件 | `GET /api/v1/articles/{slug}?view=published`，也可用 `GET /api/v1/drafts/{id}` |
| 新建草稿 | `POST /api/v1/drafts`，同一次提交重试要复用原 `Idempotency-Key` 和正文 |
| 保存文章修订 | `PATCH /api/v1/drafts/{id}`，提交完整稿件并在 `If-Match` 传入最新草稿的 ETag |

```sh
curl http://127.0.0.1:4321/api/v1/drafts \
  -H "Authorization: Bearer $BLOG_DRAFT_TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: my-article-1' \
  --data '{"slug":"my-article","title":"我的文章","markdown":"这里是我写好的正文。"}'
```

发稿时，站主在 `/admin` 打开草稿，查看预览后点击发布。公开版本在下一次请求中可见。正文支持表格、代码块、数学公式，以及原生 SSR 折叠块（以 `> [!details: 标题]` 开头的引用块）。插入视频可用 `[!video: 视频说明](<https://example.com/video.mp4>)`，单独成段。学习笔记写作与组件选型指南公开托管于 [public/skills/learning-notes.md](public/skills/learning-notes.md)（线上 `/skills/learning-notes.md`）。

## 文章内的 React 交互组件

用纯 Markdown。正文顶层独立段落写 `[!react-component](demo)`，或 `[!react-component: 说明](demo?export=Demo&text=ABCD)`。文末集中放标头为 `tsx react-component=demo` 和可选 `css react-component=demo` 的围栏。仅导入 `react`，导出函数组件。`export` 选择命名导出，其他参数为字符串。见[可运行示例](public/skills/learning-notes.md)。

点「插入 React 组件」。首次新建会自动分配可修改的标识并选中 TSX 模板，可直接粘贴代码。已有组件时可搜索本文组件或新建。选择具名组件会自动填写 `export`，其他参数按键值填写。点击正文里的「编辑组件」打开独立工作区，点击组件下方的描述可直接定位到「组件描述」输入框。桌面可拖动分隔条，窄屏在「代码」和「预览与设置」间切换。「手机」按窄栏宽度预览，不模拟设备环境。

工作区按需加载 Monaco。TSX 停笔约 250ms 自动编译，单独改 CSS 会保留预览状态。「重新运行」只重置当前实例。参数、组件描述和导出选择仅影响此处。共用算法时可在一份 TSX 中导出多个组件，修改源码前核对影响范围。点「创建独立副本」会为此处复制整份 TSX 和 CSS，保留原定义。「更多操作」也可复制引用或移除此处引用。

「完成」「插入组件」或工作区内的 `⌘S` / `Ctrl+S` 将本次修改一起写入当前编辑稿，正文可一次撤销或重做。「取消」放弃本次修改。仅切换到 Markdown 查看会保留可视化编辑历史，改写完整 Markdown 后回到可视化编辑会重建历史。保存草稿才会写入数据库。预览自动运行同页代码，仅允许可信作者和 Agent 写入，不放密钥、不读写站点数据。Shadow DOM 只隔离 CSS。

保存时静态编译并把产物随修订缓存，不在 Worker 执行。错误可保存草稿，会阻止发布和恢复。未使用定义只警告。正文仍为 SSR，组件接近视口才加载共享 React，每个实例独立挂载。无组件文章不加载 React。修改和恢复均以整篇文章为单位。

## Cloudflare 发布

1. 为预发布和生产分别创建 D1 数据库，用各自的 ID 配置 `wrangler.jsonc` 的 `DB` 绑定。首次预发布使用独立 Worker 和测试域名，在该部署的配置中填写对应路由。
2. 在 Pocket ID 的 **Administration → Clients** 中为两个环境分别创建 **Confidential** 客户端，回调地址填各自的 `https://<博客域名>/auth/callback`。为 Worker 设置 `OIDC_ISSUER`（Pocket ID 的 Discovery URL 去掉末尾的 `/.well-known/openid-configuration`）、`OIDC_CLIENT_ID`、`OIDC_CLIENT_SECRET`、`OIDC_OWNER_EMAIL`（站主在 Pocket ID 中的已验证邮箱）和 `AUTH_SECRET`（至少 32 字符的随机串，用于签名登录 Cookie）。可用 `pnpm exec wrangler secret put <名称>` 或仪表板配置。站主登录时需授权邮箱，Pocket ID 签发的 ID Token 必须包含 `email_verified: true`。
3. 在 Cloudflare Workers Builds 中，构建命令填 `pnpm build`，生产部署命令填 `pnpm deploy`。部署会自动应用尚未执行的 D1 迁移，成功后才部署 Worker；构建令牌需具备 `D1: Edit` 权限。手动部署也按这个顺序运行。若需为新库恢复现有内容，用 `pnpm exec wrangler d1 execute DB --remote --file <私有备份.sql>` 手动导入，不要提交备份。
4. 在预发布核对文章数量、旧链接、RSS、手机布局，以及从 Agent 草稿到站主发布的完整流程。生产域名使用的配置保留原 `bytespark.me` 路由。切换前保留旧 Worker 版本和 D1 备份。

`pnpm check` 检查 Astro 类型，`pnpm test` 验证初始库上的 Markdown 渲染、幂等重试、版本冲突、发布记录和恢复。
