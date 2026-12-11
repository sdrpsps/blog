import { BlogError, draftSchema } from './blog';

class RequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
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

export async function readDraft(request: Request) {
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
        if (bytes > 700_000) {
          await body.cancel();
          throw new RequestError(413, '稿件超过大小限制。');
        }
        input += decoder.decode(value, { stream: true });
      }
      input += decoder.decode();
    }
    const result = draftSchema.safeParse(JSON.parse(input));
    if (result.success) return result.data;
    throw new RequestError(400, '请检查稿件字段和长度限制。');
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, '无法读取 JSON 稿件。');
  } finally {
    body?.releaseLock();
  }
}

export async function draftResponse(action: () => Promise<Response>) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof BlogError || error instanceof RequestError) return json({ error: error.message }, error.status);
    console.error('Draft operation failed:', error instanceof Error ? error.name : 'unknown');
    return json({ error: '暂时无法处理稿件。' }, 500);
  }
}

export function serializeDraft(draft: import('./blog').Draft) {
  return {
    id: draft.id,
    slug: draft.slug,
    title: draft.title,
    markdown: draft.markdown,
    summary: draft.summary,
    tags: draft.tags,
    cover: draft.cover,
    version: draft.version,
    status: draft.publicVersion === draft.version ? 'published' : 'draft',
    hasPublishedVersion: draft.publicVersion !== null,
    updatedAt: draft.createdAt,
  };
}
