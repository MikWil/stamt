// Liten lokal server: npm start
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://localhost');
    const path = normalize(decodeURIComponent(pathname)).replace(/^[\\/]+/, '') || 'index.html';
    if (path.startsWith('..')) throw new Error('utanför roten');
    const data = await readFile(join(root, path));
    const { mtime } = await stat(join(root, path));
    res.writeHead(200, {
      'content-type': types[extname(path)] ?? 'application/octet-stream',
      'last-modified': mtime.toUTCString(),
    }).end(data);
  } catch {
    res.writeHead(404).end();
  }
}).listen(5174, '127.0.0.1', () => console.log('http://localhost:5174'));
