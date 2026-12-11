import { defineMiddleware } from 'astro:middleware';
import { env } from 'cloudflare:workers';
import { ownerFor } from './lib/auth';
import { getPublic, postPath } from './lib/blog';

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;
  if (/^\/admin(?:\/|$)/.test(pathname)) {
    const owner = await ownerFor(context);
    const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' };
    if (!owner) {
      if (['GET', 'HEAD'].includes(context.request.method)) {
        const login = `/auth/login?returnTo=${encodeURIComponent(pathname + context.url.search)}`;
        return new Response(null, { status: 302, headers: { ...headers, Location: login } });
      }
      return new Response('需要登录。', { status: 403, headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
    }
    context.locals.owner = owner;
    const response = await next();
    const guarded = new Response(response.body, response);
    for (const [key, value] of Object.entries(headers)) guarded.headers.set(key, value);
    return guarded;
  }

  if (/^\/blog(?:\/|$)/.test(pathname)) {
    const segments = pathname.slice('/blog'.length).split('/').filter(Boolean);
    if (!segments.length) return context.redirect('/posts', 308);
    try {
      const slug = segments.map(decodeURIComponent).join('/');
      const last = slug.split('/').at(-1);
      const post = slug && (await getPublic(env.DB, slug) ?? (last && last !== slug ? await getPublic(env.DB, last) : null));
      if (post) return context.redirect(postPath(post.slug), 308);
    } catch (error) {
      if (!(error instanceof URIError)) throw error;
    }
    // An unknown old URL may be used by a subsequent publication.
    return new Response(null, { status: 302, headers: { Location: '/posts', 'Cache-Control': 'no-store' } });
  }

  const isPublicPage = pathname === '/' || /^\/(posts|archive|about)(\/|$)/.test(pathname);
  if (!context.isPrerendered && isPublicPage) {
    context.locals.owner = await ownerFor(context);
  }

  const response = await next();
  if (isPublicPage || /^\/(rss\.xml|sitemap(?:-index|-0)?\.xml)$/.test(pathname)) {
    const dynamic = new Response(response.body, response);
    dynamic.headers.set('Cache-Control', context.locals.owner ? 'private, no-store' : 'no-store');
    return dynamic;
  }
  return response;
});
