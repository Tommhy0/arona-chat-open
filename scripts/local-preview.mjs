// Local-only visual trial; no account, remote API, saved live credentials or model calls.
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url));
const frontend = path.join(here, '..', 'frontend');
const require = createRequire(path.join(frontend, 'package.json'));
const vite = path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
const rawPort = process.env.ARONA_PREVIEW_PORT || '4318';
const port = Number(rawPort);
if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid preview port');
const password = randomUUID();
const login = '/login?password=' + encodeURIComponent(password) + '&autologin=1';
console.log('Local UI preview: http://127.0.0.1:' + port + login);
console.log('Preview responses are fixed examples, never real model output. Ctrl+C stops the server.');
const child = spawn(process.execPath, [vite, '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--open', login], {
  cwd: frontend, stdio: 'inherit',
  env: {...process.env, VITE_PREVIEW_PASSWORD: password, VITE_API_URL: 'http://127.0.0.1:48999', VITE_CLERK_PUBLISHABLE_KEY: ''}
});
for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => child.kill());
child.on('exit', code => process.exitCode = code ?? 0);
