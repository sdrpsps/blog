import { z } from 'zod';
import {
  createAgentDraft, createAgentWidget, getAgentArticle, getAgentWidget, listAgentArticles,
  listAgentWidgets, updateAgentDraft, updateAgentWidget,
} from './agent-service.ts';
import { BlogError, articleStatuses, articleViews, draftSchema, slugSchema } from './blog.ts';
import { widgetSchema, widgetSlug } from './widgets.ts';

export const MCP_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;

const guide = {
  uri: 'blog://guide/widgets',
  name: 'React 交互组件编写指南',
  mimeType: 'text/markdown',
};
const guideText = `# React 交互组件

- 提交单文件 TSX 和可选的独立 CSS。可导入 \`react\`，包括 Hooks。运行器会忽略 CSS 导入，请把样式放在 \`css\` 字段。其他模块不可用。
- 提供默认或命名函数组件导出。用 \`[!widget](example)\` 引用默认导出，或用 \`[!widget: 观察结果](example?export=Demo&value=3)\` 引用命名导出。引用须单独成段，查询参数会以字符串传入。
- 组件在隔离 iframe 内运行。CSS 可使用 \`--bg-grouped\`、\`--bg-cell\`、\`--bg-elevated\`、\`--label\`、\`--label-2\`、\`--label-3\`、\`--accent\`、\`--accent-fill\`、\`--accent-on-fill\`、\`--accent-text\` 和 \`--separator\`。保留键盘焦点样式和至少 44 × 44 px 的触控区，兼顾浅色、深色与减少动态效果偏好。
- 修改现有组件前先读取 \`usedBy\` 和 \`etag\`。更新会立即影响所有引用，公开组件的源码可由读者查看。
`;

const lookup = { id: z.string().min(1).max(180).optional(), slug: slugSchema.optional() };
const exactlyOne = ({ id, slug }: { id?: string; slug?: string }) => Boolean(id) !== Boolean(slug);
const lookupBy = ({ id, slug }: { id?: string; slug?: string }) => id ? { id } : { slug: slug! };
const revision = z.string().regex(/^[\w-]+$/).max(180);
const changes = z.strictObject({
  title: z.string().trim().min(1).max(200).optional(),
  markdown: z.string().min(1).max(100_000).optional(),
  summary: z.string().max(500).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
  cover: z.string().max(2048).nullable().optional(),
});

function tool<S extends z.ZodType>(
  name: string, description: string, schema: S, readOnly: boolean,
  operation: (db: D1Database, actor: string, args: z.output<S>) => Promise<unknown>,
) {
  return {
    definition: {
      name, description, inputSchema: z.toJSONSchema(schema, { io: 'input' }),
      annotations: { readOnlyHint: readOnly, ...(readOnly ? {} : { destructiveHint: false }) },
    },
    async call(db: D1Database, actor: string, args: unknown) {
      const parsed = schema.safeParse(args);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new BlogError(400, `参数无效${issue?.path.length ? `（${issue.path.join('.')}）` : ''}。${issue?.message ?? ''}`);
      }
      return operation(db, actor, parsed.data);
    },
  };
}

const tools = [
  tool('list_articles', '查找全站文章。published 包含所有有公开版本的文章，draft 包含未发布和有待发布更新的文章。',
    z.strictObject({ status: z.enum(articleStatuses).optional(), tag: z.string().optional(), query: z.string().optional(),
      limit: z.int().optional(), offset: z.int().optional() }),
    true, (db, _actor, args) => listAgentArticles(db, args)),
  tool('get_article', '用 id 或 slug 读取 Markdown。view 默认是 draft，设为 published 可读取线上版本。includeWidgets 可同时获取组件 TSX 和 CSS。',
    z.strictObject({ ...lookup, view: z.enum(articleViews).optional(), includeWidgets: z.boolean().optional() })
      .refine(exactlyOne, '请只提供 id 或 slug 中的一项。'),
    true, async (db, _actor, args) => {
      const article = await getAgentArticle(db, lookupBy(args), args);
      if (!article) throw new BlogError(404, '找不到稿件或请求的版本。');
      return article;
    }),
  tool('create_draft', '提交新草稿。同一次提交重试时请使用相同 idempotencyKey 和内容。',
    z.strictObject({ draft: draftSchema, idempotencyKey: z.string().regex(/^[\w./:-]{1,128}$/) }),
    false, (db, actor, { draft, idempotencyKey }) => createAgentDraft(db, draft, actor, idempotencyKey)),
  tool('update_draft', '用 id 或 slug 保存文章草稿。expectedVersion 使用最新 draftVersion，changes 只需提供要修改的字段。',
    z.strictObject({ ...lookup, expectedVersion: revision, changes }).refine(exactlyOne, '请只提供 id 或 slug 中的一项。'),
    false, (db, actor, args) => updateAgentDraft(db, lookupBy(args), args.expectedVersion, args.changes, actor, { partial: true })),
  tool('list_widgets', '按组件标识或标题查找交互组件。', z.strictObject({ query: z.string().optional() }),
    true, (db, _actor, { query }) => listAgentWidgets(db, query)),
  tool('get_widget', '读取组件 TSX、CSS、etag，以及草稿和公开文章的引用情况。', z.strictObject({ slug: widgetSlug }),
    true, async (db, _actor, { slug }) => {
      const widget = await getAgentWidget(db, slug);
      if (!widget) throw new BlogError(404, '找不到交互组件。');
      return widget;
    }),
  tool('create_widget', '保存新组件。提交单文件 TSX 和可选的独立 CSS。', widgetSchema,
    false, (db, actor, args) => createAgentWidget(db, args, actor)),
  tool('update_widget', '修改组件会立即影响全部引用它的线上文章。先用 get_widget 检查引用情况，再传入当前 expectedEtag 和要修改的 changes。',
    z.strictObject({ slug: widgetSlug, expectedEtag: z.string().regex(/^w_[a-f0-9]{24}$/),
      changes: z.strictObject({ title: widgetSchema.shape.title.optional(), code: widgetSchema.shape.code.optional(),
        css: z.string().max(50_000).optional() }) }),
    false, (db, actor, args) => updateAgentWidget(db, args.slug, args.expectedEtag, args.changes, actor, { partial: true })),
];

type RpcId = string | number | null;
type McpResponse = { status: number; body?: unknown };
const rpcError = (id: RpcId, code: number, message: string): McpResponse => ({
  status: 200, body: { jsonrpc: '2.0', id, error: { code, message } },
});
const rpcMessage = z.object({
  jsonrpc: z.literal('2.0'), method: z.string(), id: z.union([z.string(), z.number(), z.null()]).optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});

export async function handleMcpMessage(db: D1Database, actor: string, payload: unknown): Promise<McpResponse> {
  const parsed = rpcMessage.safeParse(payload);
  if (!parsed.success) return rpcError(null, -32600, 'Invalid Request');
  const { id, method, params } = parsed.data;
  if (id === undefined) return { status: 202 };
  const reply = (result: unknown): McpResponse => ({ status: 200, body: { jsonrpc: '2.0', id, result } });
  try {
    switch (method) {
      case 'initialize': {
        const requested = params?.protocolVersion;
        if (typeof requested !== 'string') return rpcError(id, -32602, 'Expected protocolVersion');
        return reply({
          protocolVersion: MCP_PROTOCOL_VERSIONS.find(version => version === requested) ?? MCP_PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
          serverInfo: { name: 'bytespark-blog', version: '1.0.0' },
          instructions: '可读全站的公开版本和草稿。文章改动保存到待发布的草稿，站主在后台发布。组件更新立即生效。组件使用单文件 React TSX 和独立 CSS，正文用 [!widget](slug) 单独成段引用。主题 CSS 变量和组件约定见 blog://guide/widgets。',
        });
      }
      case 'ping': return reply({});
      case 'tools/list': return reply({ tools: tools.map(tool => tool.definition) });
      case 'tools/call': {
        const selected = tools.find(tool => tool.definition.name === params?.name);
        if (!selected) return rpcError(id, -32602, 'Unknown tool');
        try {
          const result = await selected.call(db, actor, params?.arguments ?? {});
          return reply({ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] });
        } catch (error) {
          if (!(error instanceof BlogError)) throw error;
          return reply({ isError: true, content: [{ type: 'text', text: `${error.status} ${error.message}` }] });
        }
      }
      case 'resources/list': return reply({ resources: [guide] });
      case 'resources/read': {
        if (params?.uri !== guide.uri) return rpcError(id, -32602, 'Unknown resource');
        return reply({ contents: [{ uri: guide.uri, mimeType: guide.mimeType, text: guideText }] });
      }
      default: return rpcError(id, -32601, 'Method not found');
    }
  } catch (error) {
    console.error('MCP operation failed:', error instanceof Error ? error.name : 'unknown');
    return rpcError(id, -32603, 'Internal error');
  }
}
