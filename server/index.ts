import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApiRequest } from './api.ts';
import { createDatabase } from './db.ts';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');
const CLIENT_DIST = join(ROOT_DIR, 'client', 'dist');
const DB_PATH = process.env.STUDYQUEST_DB_PATH ?? join(__dirname, 'data', 'studyquest.db');
const PORT = Number(process.env.PORT ?? 3005);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const db = createDatabase(DB_PATH);

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  // Basic CORS headers for local Vite dev server.
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const handled = await handleApiRequest(req, res, db, url);
  if (handled) return;

  // Serve built React app if client/dist exists.
  if (existsSync(CLIENT_DIST)) {
    const safePath = url.pathname.replace(/^\/+/, '');
    let targetFile = resolve(CLIENT_DIST, safePath || 'index.html');
    if (!targetFile.startsWith(CLIENT_DIST)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    if (!existsSync(targetFile) || statSync(targetFile).isDirectory()) {
      targetFile = join(CLIENT_DIST, 'index.html');
    }
    const ext = extname(targetFile);
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    const content = readFileSync(targetFile);
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(content);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(
    JSON.stringify({
      error: 'Frontend build not found. Run "npm run build" or use the Vite dev server.',
    }),
  );
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`StudyQuest server running at http://localhost:${PORT}`);
  console.log(`SQLite database: ${DB_PATH}`);
});
