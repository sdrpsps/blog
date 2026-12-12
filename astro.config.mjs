import { defineConfig, sessionDrivers } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import cloudflare from '@astrojs/cloudflare';

const args = process.argv.slice(2);
const hostFlags = args.filter(arg => arg === '--host' || arg.startsWith('--host='));
const [hostFlag] = hostFlags;
const hostValue = hostFlag === '--host' ? args[args.indexOf(hostFlag) + 1] : hostFlag?.slice('--host='.length);
// Default to LAN safety unless the CLI explicitly binds to loopback.
const exposedOnNetwork = args.includes('--') || hostFlags.length !== 1 || !['127.0.0.1', 'localhost', '::1'].includes(hostValue);

export default defineConfig({
  site: 'https://bytespark.me',
  server: { host: true },
  vite: {
    plugins: [tailwindcss()],
    define: { __LAN_DEV__: JSON.stringify(exposedOnNetwork) },
  },
  output: 'server',
  devToolbar: { enabled: false },
  session: { driver: sessionDrivers.memory() },
  adapter: cloudflare({ imageService: 'passthrough' }),
});
