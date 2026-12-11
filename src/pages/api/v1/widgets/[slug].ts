import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { getAgentWidget, updateAgentWidget } from '../../../../lib/agent-service';
import { agentFor } from '../../../../lib/auth';
import { draftResponse, json, parseIfMatch, readWidgetBody, unauthorized } from '../../../../lib/http';
import { widgetSlug } from '../../../../lib/widgets';

export const GET: APIRoute = ({ request, params }) => draftResponse(async () => {
  if (!await agentFor(request)) return unauthorized();
  const widget = await getAgentWidget(env.DB, params.slug!);
  if (!widget) return json({ error: '找不到交互组件。' }, 404);
  return json(widget, 200, { ETag: `"${widget.etag}"` });
});

export const PUT: APIRoute = ({ request, params }) => draftResponse(async () => {
  const agent = await agentFor(request);
  if (!agent) return unauthorized();
  const slug = widgetSlug.safeParse(params.slug);
  if (!slug.success) return json({ error: '找不到交互组件。' }, 404);
  const etag = parseIfMatch(request);
  if (!etag) return json({ error: 'If-Match 须包含当前组件的 ETag。' }, 428);
  const widget = await updateAgentWidget(env.DB, slug.data, etag, await readWidgetBody(request, slug.data), agent);
  return json(widget, 200, { ETag: `"${widget.etag}"` });
});
