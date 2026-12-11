import type { APIRoute } from 'astro';
import { assertFormOrigin } from '../../lib/admin';
import { logout } from '../../lib/auth';

export const POST: APIRoute = async context => {
  const rejected = assertFormOrigin(context.request);
  if (rejected) return rejected;
  logout(context.cookies);
  return new Response(null, { status: 303, headers: { Location: '/', 'Cache-Control': 'no-store' } });
};
