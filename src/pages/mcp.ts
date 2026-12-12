import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { agentFor } from '../lib/auth';
import { draftResponse, json, readJsonBody, unauthorized } from '../lib/http';
import { handleMcpMessage, MCP_PROTOCOL_VERSIONS } from '../lib/mcp';

export const POST: APIRoute = ({ request, url }) => draftResponse(async () => {
  const origin = request.headers.get('Origin');
  if (origin !== null && origin !== url.origin) return json({ error: '不支持此请求来源。' }, 403);
  const agent = await agentFor(request);
  if (!agent) return unauthorized();
  const version = request.headers.get('MCP-Protocol-Version');
  if (version !== null && !MCP_PROTOCOL_VERSIONS.some(supported => supported === version)) {
    return json({ error: '不支持此 MCP 协议版本。' }, 400);
  }
  const { body, status } = await handleMcpMessage(env.DB, agent, await readJsonBody(request, 2_000_000));
  if (body === undefined) return new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
  return json(body, status);
});

export const GET: APIRoute = () => new Response(null, {
  status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store' },
});
export const DELETE = GET;
