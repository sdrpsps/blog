/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

declare const __LAN_DEV__: boolean | undefined;

declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    OIDC_ISSUER?: string;
    OIDC_CLIENT_ID?: string;
    OIDC_CLIENT_SECRET?: string;
    OIDC_OWNER_EMAIL?: string;
    AUTH_SECRET?: string;
  }
}

declare namespace App {
  interface Locals {
    owner?: string;
  }
}
