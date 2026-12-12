import { defineConfig, sessionDrivers } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import cloudflare from '@astrojs/cloudflare';

export default defineConfig({
  site: 'https://bytespark.me',
  server: { host: true },
  vite: { plugins: [tailwindcss()] },
  output: 'server',
  devToolbar: { enabled: false },
  session: { driver: sessionDrivers.memory() },
  adapter: cloudflare({ imageService: 'passthrough' }),
});
