import { desc, eq } from 'drizzle-orm';
import { base64url } from 'jose';
import { z } from 'zod';
import { agentTokens, createDb } from '../db/index.ts';
import { sha256 } from './blog.ts';

const agentIdSchema = z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,49}$/);
export const createAgentTokenSchema = z.strictObject({ agentId: agentIdSchema });

export function listAgentTokens(d1: D1Database) {
  return createDb(d1).select({
    id: agentTokens.id,
    agentId: agentTokens.agentId,
    tokenPrefix: agentTokens.tokenPrefix,
    createdAt: agentTokens.createdAt,
    lastUsedAt: agentTokens.lastUsedAt,
  }).from(agentTokens).orderBy(desc(agentTokens.createdAt), agentTokens.id).all();
}

export async function createAgentToken(d1: D1Database, input: z.input<typeof createAgentTokenSchema>, createdBy: string) {
  const { agentId } = createAgentTokenSchema.parse(input);
  const token = 'bsp_' + base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256(token);
  const tokenPrefix = token.slice(0, 10);
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  await createDb(d1).insert(agentTokens).values({ id, agentId, tokenHash, tokenPrefix, createdBy, createdAt }).run();
  return { id, agentId, tokenPrefix, createdAt, token };
}

export async function revokeAgentToken(d1: D1Database, id: string) {
  await createDb(d1).delete(agentTokens).where(eq(agentTokens.id, id)).run();
}

export async function authenticateAgentToken(d1: D1Database, bearerToken: string) {
  if (!/^[\w-]{32,160}$/.test(bearerToken)) return;
  const hash = await sha256(bearerToken);
  const row = await createDb(d1).update(agentTokens)
    .set({ lastUsedAt: new Date().toISOString() })
    .where(eq(agentTokens.tokenHash, hash))
    .returning({ agentId: agentTokens.agentId }).get();
  return row ? `agent:${row.agentId}` : undefined;
}
