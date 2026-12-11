import type { APIRoute } from 'astro';
import rss from '@astrojs/rss';
import { env } from 'cloudflare:workers';
import { config } from '../lib/config';
import { listPublic, postPath } from '../lib/blog';

export const GET: APIRoute = async ({ site }) => rss({
  title: config.metadata.title,
  description: config.metadata.description,
  site: site!,
  items: (await listPublic(env.DB)).map(post => ({
    title: post.title,
    pubDate: new Date(post.publishedAt),
    description: post.summary ?? '',
    link: postPath(post.slug),
  })),
  customData: '<language>zh-CN</language>',
});
