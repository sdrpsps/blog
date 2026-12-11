import type { APIRoute } from 'astro';
import { finishLogin, pocketIdConfigured } from '../../lib/auth';

export const GET: APIRoute = async context => {
  let returnTo: string | undefined;
  if (pocketIdConfigured()) {
    try {
      returnTo = await finishLogin(context);
    } catch (error) {
      console.error('Pocket ID 登录失败', error instanceof Error ? error.message : 'unknown');
    }
  }
  if (!returnTo) {
    return new Response('登录失败，请返回后台重试。', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  return new Response(null, { status: 303, headers: { Location: returnTo, 'Cache-Control': 'no-store' } });
};
