import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema.ts';

export function createDb(d1: D1Database) {
  return drizzle(d1, { schema });
}

export { posts, revisions, publicationEvents, widgets, agentTokens, type PublicationAction } from './schema.ts';
