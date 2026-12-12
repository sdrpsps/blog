import { BlogError, articleStatuses, articleViews, draftSchema, type Draft } from './blog.ts';

class RequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function json(data: unknown, status = 200, headers?: HeadersInit) {
  const response = Response.json(data, { status, headers });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export function unauthorized() {
  return json({ error: '需要有效的 Agent 令牌。' }, 401, { 'WWW-Authenticate': 'Bearer' });
}

export async function readJsonBody(request: Request, maxBytes: number): Promise<unknown> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) {
    throw new RequestError(415, '请求格式须为 application/json。');
  }
  const body = request.body?.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let input = '';
  try {
    if (body) {
      for (;;) {
        const { done, value } = await body.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxBytes) {
          await body.cancel();
          throw new RequestError(413, '请求正文超过大小限制。');
        }
        input += decoder.decode(value, { stream: true });
      }
      input += decoder.decode();
    }
    return JSON.parse(input);
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, '无法读取 JSON 正文。');
  } finally {
    body?.releaseLock();
  }
}

export async function readDraft(request: Request) {
  const result = draftSchema.safeParse(await readJsonBody(request, 2_000_000));
  if (!result.success) throw new RequestError(400, '请检查稿件字段和长度限制。');
  return result.data;
}

export function parseIfMatch(request: Request) {
  return request.headers.get('If-Match')?.match(/^"([\w-]+)"$/)?.[1];
}

function queryChoice<T extends string>(params: URLSearchParams, name: string, choices: readonly T[]) {
  const value = params.get(name);
  if (value === null) return undefined;
  const choice = choices.find(option => option === value);
  if (choice === undefined) throw new RequestError(400, `不支持的 ${name} 参数。`);
  return choice;
}

function queryInteger(params: URLSearchParams, name: string) {
  const value = params.get(name);
  if (value === null) return undefined;
  const integer = Number(value);
  if (!/^-?\d+$/.test(value) || !Number.isSafeInteger(integer)) {
    throw new RequestError(400, `${name} 须为整数。`);
  }
  return integer;
}

export function articleFilter(params: URLSearchParams) {
  return {
    status: queryChoice(params, 'status', articleStatuses),
    tag: params.get('tag') ?? undefined,
    query: params.get('q') ?? undefined,
    limit: queryInteger(params, 'limit'),
    offset: queryInteger(params, 'offset'),
  };
}

export function articleOptions(params: URLSearchParams) {
  return {
    view: queryChoice(params, 'view', articleViews),
  };
}

export async function draftResponse(action: () => Promise<Response>) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof BlogError || error instanceof RequestError) return json({ error: error.message }, error.status);
    console.error('Agent operation failed:', error instanceof Error ? error.name : 'unknown');
    return json({ error: '暂时无法处理 Agent 请求。' }, 500);
  }
}

export function serializeDraft(draft: Draft) {
  return {
    id: draft.id,
    slug: draft.slug,
    owner: draft.owner,
    title: draft.title,
    markdown: draft.markdown,
    diagnostics: draft.compiledComponents?.diagnostics ?? [],
    summary: draft.summary,
    tags: draft.tags,
    cover: draft.cover,
    version: draft.version,
    draftVersion: draft.version,
    publishedVersion: draft.publicVersion,
    publishedAt: draft.publishedAt,
    status: draft.publicVersion === draft.version ? 'published' : 'draft',
    hasPublishedVersion: draft.publicVersion !== null,
    updatedAt: draft.createdAt,
  };
}
