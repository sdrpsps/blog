import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { getAgentArticle, updateAgentDraft } from '../../../../lib/agent-service';
import { agentFor } from '../../../../lib/auth';
import { articleOptions, draftResponse, json, parseIfMatch, readDraft, unauthorized } from '../../../../lib/http';

export const GET: APIRoute = ({ request, params, url }) => draftResponse(async () => {
  if (!await agentFor(request)) return unauthorized();
  const article = await getAgentArticle(env.DB, { id: params.id! }, articleOptions(url.searchParams));
  if (!article) return json({ error: '找不到稿件或请求的版本。' }, 404);
  return json(article, 200, { ETag: `"${article.version}"` });
});

export const PATCH: APIRoute = ({ request, params }) => draftResponse(async () => {
  const agent = await agentFor(request);
  if (!agent) return unauthorized();
  const version = parseIfMatch(request);
  if (!version) return json({ error: 'If-Match 须包含当前稿件的 ETag。' }, 428);
  const draft = await updateAgentDraft(env.DB, { id: params.id! }, version, await readDraft(request), agent);
  return json(draft, 200, { ETag: `"${draft.version}"` });
});
