import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { agentFor } from '../../../../lib/auth';
import { createDraft } from '../../../../lib/blog';
import { draftResponse, json, readDraft, serializeDraft, unauthorized } from '../../../../lib/http';

export const POST: APIRoute = ({ request }) => draftResponse(async () => {
  const agent = await agentFor(request);
  if (!agent) return unauthorized();
  const key = request.headers.get('Idempotency-Key');
  if (!key || !/^[\w./:-]{1,128}$/.test(key)) {
    return json({ error: '需要有效的 Idempotency-Key。' }, 400);
  }
  const result = await createDraft(env.DB, await readDraft(request), agent, key);
  const draft = serializeDraft(result.draft);
  return json(draft, result.created ? 201 : 200, {
    Location: `/api/v1/drafts/${draft.id}`,
    ETag: `"${draft.version}"`,
  });
});
