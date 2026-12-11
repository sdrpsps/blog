import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { createAgentDraft, listAgentArticles } from '../../../../lib/agent-service';
import { agentFor } from '../../../../lib/auth';
import { articleFilter, draftResponse, json, readDraft, unauthorized } from '../../../../lib/http';

export const GET: APIRoute = ({ request, url }) => draftResponse(async () => {
  if (!await agentFor(request)) return unauthorized();
  return json(await listAgentArticles(env.DB, articleFilter(url.searchParams)));
});

export const POST: APIRoute = ({ request }) => draftResponse(async () => {
  const agent = await agentFor(request);
  if (!agent) return unauthorized();
  const key = request.headers.get('Idempotency-Key');
  if (!key || !/^[\w./:-]{1,128}$/.test(key)) {
    return json({ error: '需要有效的 Idempotency-Key。' }, 400);
  }
  const { created, draft } = await createAgentDraft(env.DB, await readDraft(request), agent, key);
  return json(draft, created ? 201 : 200, {
    Location: `/api/v1/drafts/${draft.id}`,
    ETag: `"${draft.version}"`,
  });
});
