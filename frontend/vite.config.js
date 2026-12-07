import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { voiceServer } from './voiceServer.js';

// Dev-server only: POST /__capture?name=foo.png with an image body saves it to docs/media, so
// README screenshots can be taken from the running game (window.__capture in src/main.js).
const capture = {
  name: 'humansim-capture',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__capture', (req, res) => {
      const query = new URL(req.url, 'http://x').searchParams;
      const name = query.get('name') ?? '';
      if (req.method !== 'POST' || !/^[\w-]+\.(png|jpg)$/.test(name)) {
        res.statusCode = 400;
        res.end('bad request');
        return;
      }
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const dir = resolve(__dirname, query.has('visuals') ? '../docs/visuals' : '../docs/media');
        mkdirSync(dir, { recursive: true });
        writeFileSync(resolve(dir, name), Buffer.concat(chunks));
        res.end('saved');
      });
    });
  },
};

export default defineConfig({
  base: './',
  plugins: [capture, voiceServer()],
  server: { port: Number(process.env.PORT ?? 5173), strictPort: true },
  build: { chunkSizeWarningLimit: 900 }, // three.js alone is ~600 kB minified
});
