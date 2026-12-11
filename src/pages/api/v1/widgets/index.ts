import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { createAgentWidget, listAgentWidgets } from '../../../../lib/agent-service';
import { agentFor } from '../../../../lib/auth';
import { draftResponse, json, readWidgetBody, unauthorized } from '../../../../lib/http';

export const GET: APIRoute = ({ request, url }) => draftResponse(async () => {
  if (!await agentFor(request)) return unauthorized();
  const items = await listAgentWidgets(env.DB, url.searchParams.get('q') ?? undefined);
  return json({ items });
});

export const POST: APIRoute = ({ request }) => draftResponse(async () => {
  const agent = await agentFor(request);
  if (!agent) return unauthorized();
  const widget = await createAgentWidget(env.DB, await readWidgetBody(request), agent);
  return json(widget, 201, { Location: `/api/v1/widgets/${widget.slug}`, ETag: `"${widget.etag}"` });
});
