import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { listPublic, postPath } from '../lib/blog';

export const GET: APIRoute = async ({ site }) => {
  const entries = ['/', '/posts', '/archive', '/about'].map(path => ({ path, modified: '' }));
  for (const post of await listPublic(env.DB)) {
    entries.push({ path: postPath(post.slug), modified: post.publicUpdatedAt });
  }
  const rows = entries.map(({ path, modified }) => {
    const lastmod = modified ? `<lastmod>${new Date(modified).toISOString()}</lastmod>` : '';
    return `<url><loc>${new URL(path, site).href}</loc>${lastmod}</url>`;
  });
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${rows.join('')}</urlset>`, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
