import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleProxyRequest } from './proxyHandler.mjs';
import { handlePitNotesRequest } from './pitNotesHandler.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const PORT = Number(process.env.PORT) || 9005;
const HOST = process.env.HOST || '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (reqUrl.pathname.startsWith('/api/pit-notes')) {
    await handlePitNotesRequest(req, res);
    return;
  }
  if (reqUrl.pathname.startsWith('/api/proxy')) {
    await handleProxyRequest(req, res);
    return;
  }

  const safePath = path.normalize(reqUrl.pathname).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safePath === '/' ? 'index.html' : safePath);

  try {
    const stat = await fs.stat(filePath);
    if (stat.isDirectory()) filePath = path.join(filePath, 'index.html');
  } catch {
    filePath = path.join(DIST_DIR, 'index.html');
  }

  try {
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    res.statusCode = 200;
    res.setHeader(
      'Content-Type',
      MIME_TYPES[ext] || 'application/octet-stream',
    );
    res.end(data);
  } catch {
    res.statusCode = 404;
    res.end('Build not found. Run npm run build first.');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`FTC//SCOUT server listening on http://${HOST}:${PORT}`);
});
