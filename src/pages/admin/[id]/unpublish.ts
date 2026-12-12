import { env } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { adminProblem, assertFormOrigin } from '../../../lib/admin';
import { changePublication, decodeRouteParam } from '../../../lib/blog';

export const POST: APIRoute = async ({ request, params, locals, redirect }) => {
  const denied = assertFormOrigin(request);
  if (denied) return denied;
  const id = decodeRouteParam(params.id);
  try {
    const form = await request.formData();
    const version = form.get('version');
    if (typeof version !== 'string' || !version) {
      return new Response('缺少当前公开版本，请重新打开页面。', { status: 400 });
    }
    await changePublication(env.DB, id, 'unpublish', version, version, locals.owner!);
    return redirect(form.get('fromList') === '1' ? '/admin' : `/admin/${encodeURIComponent(id)}`, 303);
  } catch (error) {
    const problem = adminProblem(error);
    return new Response(problem.message, { status: problem.status });
  }
};
