import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { getWidget, widgetSlug } from '../../../../lib/widgets';

export const GET: APIRoute = async ({ params }) => {
  const slug = widgetSlug.safeParse(params.slug);
  const widget = slug.success ? await getWidget(env.DB, slug.data) : undefined;
  if (!widget) return new Response('未找到交互组件。', { status: 404 });
  const { title, code, css } = widget;
  return Response.json({ slug: widget.slug, title, code, css });
};
