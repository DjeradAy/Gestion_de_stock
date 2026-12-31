import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { apply, initialState } from './operations.js';
import { dayOf } from './src/stock.js';

const root = fileURLToPath(new URL('.', import.meta.url));
const directory = process.env.DATA_DIR || join(root, 'data');
mkdirSync(directory, { recursive: true });
const database = new DatabaseSync(join(directory, 'stock.sqlite'));
database.exec(`
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, body TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS requests (token TEXT PRIMARY KEY, body TEXT NOT NULL);
`);
database.prepare('INSERT OR IGNORE INTO state VALUES (1, ?)').run(JSON.stringify(initialState()));
const load = () => JSON.parse(database.prepare('SELECT body FROM state WHERE id = 1').get().body);

function change(body) {
  const { action, payload, token } = body;
  if (typeof token !== 'string' || !/^[a-f0-9]{32}$/.test(token) || !payload || typeof payload !== 'object') {
    throw new Error('Saisie invalide.');
  }
  database.exec('BEGIN IMMEDIATE');
  try {
    const state = load();
    const fingerprint = JSON.stringify({ action, payload });
    const previous = database.prepare('SELECT body FROM requests WHERE token = ?').get(token);
    if (previous && previous.body !== fingerprint) throw new Error('Identifiant de saisie déjà utilisé.');
    if (!previous) {
      apply(state, action, payload);
      database.prepare('UPDATE state SET body = ? WHERE id = 1').run(JSON.stringify(state));
      database.prepare('INSERT INTO requests VALUES (?, ?)').run(token, fingerprint);
    }
    database.exec('COMMIT');
    return state;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

const types = { js: 'text/javascript', css: 'text/css' };
createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/api/stock' && request.method === 'GET') {
    return json(response, 200, { ...load(), today: dayOf() });
  }
  if (path === '/api/stock' && request.method === 'POST') {
    if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
      return json(response, 415, { error: 'Le format JSON est requis.' });
    }
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 65536) return json(response, 413, { error: 'Saisie trop volumineuse.' });
        chunks.push(chunk);
      }
      const state = change(JSON.parse(Buffer.concat(chunks).toString()));
      return json(response, 200, { ...state, today: dayOf() });
    } catch (error) {
      if (error.code?.startsWith('ERR_SQLITE')) {
        console.error(error);
        return json(response, 503, { error: 'Base indisponible. Réessaie la même saisie.' });
      }
      return json(response, 400, { error: error.message });
    }
  }
  const asset = /^\/assets\/([\w.-]+\.(js|css))$/.exec(path);
  if (request.method === 'GET' && (path === '/' || asset)) {
    try {
      const filename = asset ? join('assets', asset[1]) : 'index.html';
      const content = readFileSync(join(root, 'dist', filename));
      response.writeHead(200, {
        'Content-Type': (asset ? types[asset[2]] : 'text/html') + '; charset=utf-8',
        'Cache-Control': asset ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      return response.end(content);
    } catch {
      return json(response, 404, { error: 'Fichier introuvable. Lance npm run build.' });
    }
  }
  return json(response, 404, { error: 'Page introuvable.' });
}).listen(Number(process.env.PORT ?? 8080), '0.0.0.0');
