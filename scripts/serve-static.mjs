import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const staticRoot = path.join(projectRoot, 'build');
const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? '127.0.0.1';

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
};

async function findFile(requestPath) {
  const normalized = path.posix.normalize(requestPath).replace(/^(\.\.[/\\])+/, '');
  const relative = normalized.replace(/^\/+/, '');
  const candidates = [];

  if (relative === '' || relative.endsWith('/')) {
    candidates.push(path.join(relative, 'index.html'));
    if (relative !== '') {
      candidates.push(`${relative.replace(/\/+$/, '')}.html`);
    }
  } else {
    candidates.push(relative, `${relative}.html`, path.join(relative, 'index.html'));
  }

  for (const candidate of candidates) {
    const absolutePath = path.resolve(staticRoot, candidate);
    const relativeToRoot = path.relative(staticRoot, absolutePath);

    if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) {
      continue;
    }

    try {
      const info = await stat(absolutePath);
      if (info.isFile()) {
        return absolutePath;
      }
    } catch {
      // 尝试下一个候选路径
    }
  }

  return null;
}

const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Method Not Allowed');
    return;
  }

  let pathname;

  try {
    pathname = decodeURIComponent(new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`).pathname);
  } catch {
    response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Bad Request');
    return;
  }

  let filePath = await findFile(pathname);

  if (!filePath) {
    filePath = path.join(staticRoot, '404.html');
    response.statusCode = 404;
  } else {
    response.statusCode = 200;
  }

  try {
    const info = await stat(filePath);
    response.setHeader('Content-Type', mimeTypes[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream');
    response.setHeader('Content-Length', info.size);
    response.setHeader('Cache-Control', 'no-store');

    if (request.method === 'HEAD') {
      response.end();
      return;
    }

    createReadStream(filePath).pipe(response);
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not Found');
  }
});

server.listen(port, host, () => {
  console.log(`Static server listening on http://${host}:${port} (root: ${staticRoot})`);
});
