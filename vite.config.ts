/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// Phones only allow camera access over HTTPS. `npm run dev:phone` turns on a
// self-signed cert so you can open https://<your-mac-ip>:5173 over Wi-Fi.
// (Plain `npm run dev` is fine on the laptop: localhost counts as secure.)
const https = !!process.env.HTTPS;
export default defineConfig(({ command }) => ({
  base: './',
  plugins: command === 'serve' && https ? [basicSsl()] : [],
  server: { host: https, port: 5173 },
  test: { include: ['tests/**/*.test.ts'] },
}));
