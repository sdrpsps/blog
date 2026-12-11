import type { APIRoute } from 'astro';
import { loginUrl, pocketIdConfigured, safeReturnTo } from '../../lib/auth';

export const GET: APIRoute = async context => {
  if (!pocketIdConfigured()) {
    return new Response('Pocket ID 登录尚未配置。', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  const target = await loginUrl(context, safeReturnTo(context.url.searchParams.get('returnTo')));
  return new Response(null, { status: 302, headers: { Location: target, 'Cache-Control': 'no-store' } });
};
