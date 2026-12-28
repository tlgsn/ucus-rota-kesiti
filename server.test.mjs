import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const status = (port, path) => new Promise((ok, no) => {
  http.get({ host: '127.0.0.1', port, path, agent: false }, r => { r.resume(); ok(r.statusCode); }).on('error', no);
});

test('geçersiz adres sunucuyu durdurmaz', { timeout: 20000 }, async t => {
  const s = net.createServer().listen(0, '127.0.0.1');
  await once(s, 'listening');
  const { port } = s.address();
  await new Promise(ok => s.close(ok));
  const app = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))],
    { env: { ...process.env, PORT: port, HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => app.kill());
  await once(app.stdout, 'data');
  assert.equal(await status(port, '//'), 400);
  assert.equal(await status(port, '/'), 200);
});
