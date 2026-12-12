import { z } from 'zod';
import {
  createAgentDraft, getAgentArticle, listAgentArticles, updateAgentDraft,
} from './agent-service.ts';
import { BlogError, articleStatuses, articleViews, draftSchema, slugSchema } from './blog.ts';
import { markdownLimit } from './component-markdown.ts';

export const MCP_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;

const componentGuide = {
  uri: 'blog://guide/react-components',
  name: 'React 交互组件与原生语法指南',
  mimeType: 'text/markdown',
};
const componentGuideText = `# 原生 Markdown 扩展语法与 React 交互组件

## 优先使用原生 SSR 语法（零客户端 JS）
- 折叠拓展块：使用以 \`> [!details: 标题]\` 开头的引用块（空一行后写正文），服务端直接渲染为原生 \`<details>\`。纯静态折叠内容不要新建 React 组件。
- 独立视频：\`[!video: 视频说明](<https://example.com/clip.mp4>)\`，单独成段。
- 同时支持 GFM 表格、代码高亮、KaTeX 数学公式（\`$...$\` / \`$$...$$\`）与带题注图片。

## React 交互组件
- 顶层独立段落用 \`[!react-component](demo)\` 或 \`[!react-component: 观察](demo?export=Demo&value=3)\`。export 选择命名导出，其他参数按字符串传入。
- 文末集中写代码围栏，标头为 \`tsx react-component=demo\` 和可选的 \`css react-component=demo\`。只导入 react，导出函数组件。独立演示用不同标识。共用算法时可在同一份 TSX 中导出多个组件，修改后核对所有引用。每处交互状态独立。
- Shadow DOM 只隔离样式。预览自动执行可信代码，禁用密钥、外部请求和页面级副作用。使用 --label、--bg-cell 等主题变量，检查深浅色、键盘焦点和 44 × 44 px 触控区。
- 仅审核时只读，说明版本、位置、依据和建议。一次 get_article 即可审核正文、源码与 diagnostics。错误可存草稿，会阻止发布和恢复。完整指南见 https://bytespark.me/skills/learning-notes.md 。

[!react-component](demo)

\`\`\`tsx react-component=demo
import { useState } from 'react';
export default function Demo() {
  const [n, setN] = useState(0);
  return <button type="button" onClick={() => setN(n + 1)}>加一 · {n}</button>;
}
\`\`\`

\`\`\`css react-component=demo
button { color: var(--label); background: var(--bg-cell); }
\`\`\`
`;

const writingGuide = {
  uri: 'blog://guide/writing',
  name: '学习笔记写作指南',
  mimeType: 'text/markdown',
};
const writingGuideText = `# Sunny's Space · 学习笔记写作原则

公开完整版见 https://bytespark.me/skills/learning-notes.md

- 仅要求审核时只读，按位置、依据、建议报告问题，不改稿、不保存、不发布。尊重原意，不虚构经历或观点。
- 明确要求改稿才读取最新 draft，保护未发布内容，提交完整 Markdown（含文末 TSX/CSS），由站主发布。
- 面向「半年后完全忘记细节的自己」写作，目标是重读文章并操作组件即可恢复理解。
- 直接进入问题，不写为了「去 AI 味」强加的元开场白。
- 采用「提出直觉设想 → 分析为何行不通 → 引出解决方案」的叙事节奏，先讲为什么需要，再讲是什么和怎么工作。
- 严守单篇知识边界，不硬塞后续主题；保留真实踩坑误区并放进对应节点拆解；明确标注教学简化规则与生产实现的区别。
- 静态折叠说明使用原生 \`> [!details: 标题]\`；需要动态步进演示时再编写单一职责、上下文自包含的 React 组件。
- 修改组件描述和参数时只改对应的引用，改文末共享定义需核对所有受影响的演示。
`;

const resources = [
  { meta: componentGuide, text: componentGuideText },
  { meta: writingGuide, text: writingGuideText },
];

const lookup = { id: z.string().min(1).max(180).optional(), slug: slugSchema.optional() };
const exactlyOne = ({ id, slug }: { id?: string; slug?: string }) => Boolean(id) !== Boolean(slug);
const lookupBy = ({ id, slug }: { id?: string; slug?: string }) => id ? { id } : { slug: slug! };
const revision = z.string().regex(/^[\w-]+$/).max(180);
const changes = z.strictObject({
  title: z.string().trim().min(1).max(200).optional(),
  markdown: z.string().min(1).max(markdownLimit).optional(),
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
  tool('get_article', '用 id 或 slug 读取 Markdown。view 默认是 draft，设为 published 可读取线上版本。正文已含文末组件 TSX 和 CSS，diagnostics 给出问题。审核只读。',
    z.strictObject({ ...lookup, view: z.enum(articleViews).optional() })
      .refine(exactlyOne, '请只提供 id 或 slug 中的一项。'),
    true, async (db, _actor, args) => {
      const article = await getAgentArticle(db, lookupBy(args), args);
      if (!article) throw new BlogError(404, '找不到稿件或请求的版本。');
      return article;
    }),
  tool('create_draft', '仅在明确要求新建时提交完整草稿，审核不调用。同一次提交重试时请使用相同 idempotencyKey 和内容。',
    z.strictObject({ draft: draftSchema, idempotencyKey: z.string().regex(/^[\w./:-]{1,128}$/) }),
    false, (db, actor, { draft, idempotencyKey }) => createAgentDraft(db, draft, actor, idempotencyKey)),
  tool('update_draft', '仅在明确要求修改时保存草稿。先读最新草稿，修改 markdown 须传入含文末定义的完整内容。expectedVersion 使用最新 draftVersion，changes 只需提供要修改的字段。',
    z.strictObject({ ...lookup, expectedVersion: revision, changes }).refine(exactlyOne, '请只提供 id 或 slug 中的一项。'),
    false, (db, actor, args) => updateAgentDraft(db, lookupBy(args), args.expectedVersion, args.changes, actor, { partial: true })),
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
          serverInfo: { name: 'bytespark-blog', version: '2.0.0' },
          instructions: '审核文章默认只读，提供问题位置、依据和建议。明确要求改稿才读取最新 draft，保留未发布改动，按 draftVersion 保存完整 Markdown，站主发布。正文优先用 [!details: 标题]、[!video: 说明] 等原生语法。交互使用 [!react-component](demo)，文末附 tsx react-component=demo 和可选 css react-component=demo。先读 blog://guide/writing 与 blog://guide/react-components。',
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
      case 'resources/list': return reply({ resources: resources.map(item => item.meta) });
      case 'resources/read': {
        const found = resources.find(item => item.meta.uri === params?.uri);
        if (!found) return rpcError(id, -32602, 'Unknown resource');
        return reply({ contents: [{ uri: found.meta.uri, mimeType: found.meta.mimeType, text: found.text }] });
      }
      default: return rpcError(id, -32601, 'Method not found');
    }
  } catch (error) {
    console.error('MCP operation failed:', error instanceof Error ? error.name : 'unknown');
    return rpcError(id, -32603, 'Internal error');
  }
}
