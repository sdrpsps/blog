import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { getAgentArticle } from '../../../../lib/agent-service';
import { agentFor } from '../../../../lib/auth';
import { decodeRouteParam, slugSchema } from '../../../../lib/blog';
import { articleOptions, draftResponse, json, unauthorized } from '../../../../lib/http';

export const GET: APIRoute = ({ request, params, url }) => draftResponse(async () => {
  if (!await agentFor(request)) return unauthorized();
  const slug = slugSchema.safeParse(decodeRouteParam(params.slug));
  if (!slug.success) return json({ error: '找不到稿件。' }, 404);
  const article = await getAgentArticle(env.DB, { slug: slug.data }, articleOptions(url.searchParams));
  if (!article) return json({ error: '找不到稿件或请求的版本。' }, 404);
  return json(article, 200, { ETag: `"${article.version}"` });
});
