import { defineConfig, sessionDrivers } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';

export default defineConfig({
  site: 'https://bytespark.me',
  server: { host: true },
  vite: { plugins: [tailwindcss()] },
  integrations: [react()],
  output: 'server',
  devToolbar: { enabled: false },
  session: { driver: sessionDrivers.memory() },
  adapter: cloudflare({ imageService: 'passthrough' }),
});
