import { env } from 'cloudflare:workers';
import type { AstroCookies } from 'astro';
import { base64url, createRemoteJWKSet, jwtVerify, SignJWT, type JWTPayload } from 'jose';
import { sha256 } from './blog';

type AuthContext = { url: URL; cookies: AstroCookies };
type Provider = { issuer: string; authorization_endpoint: string; token_endpoint: string; jwks_uri: string };

const SESSION_COOKIE = '__Host-admin-session';
const LOGIN_COOKIE = '__Host-admin-login';
const SESSION_SECONDS = 12 * 60 * 60;
const LOGIN_SECONDS = 10 * 60;
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;

let provider: Promise<Provider> | undefined;
let providerKeys: ReturnType<typeof createRemoteJWKSet> | undefined;

const signingKey = () => env.AUTH_SECRET && env.AUTH_SECRET.length >= 32 ? new TextEncoder().encode(env.AUTH_SECRET) : undefined;
const ownerEmail = () => env.OIDC_OWNER_EMAIL?.trim().toLowerCase();
const randomToken = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
const callbackUrl = (url: URL) => new URL('/auth/callback', url.origin).href;

export function pocketIdConfigured() {
  return Boolean(env.OIDC_ISSUER?.startsWith('https://') && env.OIDC_CLIENT_ID && env.OIDC_CLIENT_SECRET && ownerEmail() && signingKey());
}

export function safeReturnTo(value: string | null) {
  return value && /^\/admin(?:[/?#]|$)/.test(value) ? value : '/admin';
}

async function seal(payload: JWTPayload, audience: string, seconds: number) {
  return new SignJWT(payload).setProtectedHeader({ alg: 'HS256' }).setAudience(audience)
    .setIssuedAt().setExpirationTime(`${seconds}s`).sign(signingKey()!);
}

async function unseal(token: string | undefined, audience: string) {
  const key = signingKey();
  if (!token || !key) return;
  try {
    return (await jwtVerify(token, key, { audience, algorithms: ['HS256'] })).payload;
  } catch {
    // Expired or tampered cookies are treated as signed out.
  }
}

function discover() {
  provider ??= (async () => {
    const issuer = env.OIDC_ISSUER!.replace(/\/+$/, '');
    const response = await fetch(`${issuer}/.well-known/openid-configuration`);
    if (!response.ok) throw new Error(`OIDC discovery failed: ${response.status}`);
    const config = await response.json() as Provider;
    if (config.issuer?.replace(/\/+$/, '') !== issuer) throw new Error('OIDC issuer mismatch');
    return config;
  })().catch(error => {
    provider = undefined;
    throw error;
  });
  return provider;
}

export async function ownerFor({ url, cookies }: AuthContext) {
  if (import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    return 'local-owner';
  }
  const email = ownerEmail();
  const payload = await unseal(cookies.get(SESSION_COOKIE)?.value, 'admin-session');
  // Changing OIDC_OWNER_EMAIL invalidates existing sessions.
  if (email && payload?.sub === `owner:${email}`) return payload.sub;
}

export async function loginUrl({ url, cookies }: AuthContext, returnTo: string) {
  const config = await discover();
  const state = randomToken();
  const nonce = randomToken();
  const verifier = randomToken();
  const challenge = base64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  cookies.set(LOGIN_COOKIE, await seal({ state, nonce, verifier, returnTo }, 'admin-login', LOGIN_SECONDS), { ...cookieOptions, maxAge: LOGIN_SECONDS });

  const target = new URL(config.authorization_endpoint);
  for (const [key, value] of Object.entries({
    response_type: 'code', client_id: env.OIDC_CLIENT_ID!, redirect_uri: callbackUrl(url), scope: 'openid email',
    state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
  })) target.searchParams.set(key, value);
  return target.href;
}

/** Completes the authorization code flow and returns the post-login path, or nothing when login is rejected. */
export async function finishLogin({ url, cookies }: AuthContext) {
  const login = await unseal(cookies.get(LOGIN_COOKIE)?.value, 'admin-login');
  cookies.delete(LOGIN_COOKIE, cookieOptions);
  const code = url.searchParams.get('code');
  if (!login || !code || url.searchParams.get('state') !== login.state || typeof login.verifier !== 'string') return;

  const config = await discover();
  const clientId = env.OIDC_CLIENT_ID!;
  const credentials = btoa(`${encodeURIComponent(clientId)}:${encodeURIComponent(env.OIDC_CLIENT_SECRET!)}`);
  const response = await fetch(config.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', Authorization: `Basic ${credentials}` },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: callbackUrl(url), code_verifier: login.verifier }),
  });
  if (!response.ok) throw new Error(`OIDC token exchange failed: ${response.status}`);
  const { id_token: idToken } = await response.json() as { id_token?: unknown };
  if (typeof idToken !== 'string') return;

  providerKeys ??= createRemoteJWKSet(new URL(config.jwks_uri));
  const { payload } = await jwtVerify(idToken, providerKeys, {
    issuer: config.issuer, audience: clientId, requiredClaims: ['exp', 'iat', 'sub'],
  });
  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : undefined;
  if (payload.nonce !== login.nonce || payload.email_verified !== true || !email || email !== ownerEmail()) return;

  cookies.set(SESSION_COOKIE, await seal({ sub: `owner:${email}` }, 'admin-session', SESSION_SECONDS), { ...cookieOptions, maxAge: SESSION_SECONDS });
  return safeReturnTo(typeof login.returnTo === 'string' ? login.returnTo : null);
}

export function logout(cookies: AstroCookies) {
  cookies.delete(SESSION_COOKIE, cookieOptions);
}

export async function agentFor(request: Request) {
  const match = request.headers.get('Authorization')?.match(/^Bearer ([\w-]{32,160})$/i);
  if (!match || !env.BLOG_AGENT_TOKENS) return;
  const hash = await sha256(match[1]);
  try {
    const agents: unknown = JSON.parse(env.BLOG_AGENT_TOKENS);
    if (!agents || typeof agents !== 'object') return;
    for (const [id, value] of Object.entries(agents)) {
      if (!/^[a-z0-9][a-z0-9-]{0,49}$/.test(id) || typeof value !== 'string' || !/^[a-f\d]{64}$/.test(value)) continue;
      let difference = 0;
      for (let i = 0; i < hash.length; i++) difference |= hash.charCodeAt(i) ^ value.charCodeAt(i);
      if (difference === 0) return `agent:${id}`;
    }
  } catch {
    // Malformed secret configuration fails closed.
  }
}
