import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { agentFor } from '../../../../lib/auth';
import { getDraft, updateDraft } from '../../../../lib/blog';
import { draftResponse, json, readDraft, serializeDraft, unauthorized } from '../../../../lib/http';

export const GET: APIRoute = ({ request, params }) => draftResponse(async () => {
  const agent = await agentFor(request);
  if (!agent) return unauthorized();
  const draft = await getDraft(env.DB, params.id!, agent);
  if (!draft) return json({ error: '找不到稿件。' }, 404);
  return json(serializeDraft(draft), 200, { ETag: `"${draft.version}"` });
});

export const PATCH: APIRoute = ({ request, params }) => draftResponse(async () => {
  const agent = await agentFor(request);
  if (!agent) return unauthorized();
  const version = request.headers.get('If-Match')?.match(/^"([\w-]+)"$/)?.[1];
  if (!version) return json({ error: 'If-Match 须包含当前稿件的 ETag。' }, 428);
  const draft = await updateDraft(env.DB, params.id!, version, await readDraft(request), agent, agent);
  return json(serializeDraft(draft), 200, { ETag: `"${draft.version}"` });
});
