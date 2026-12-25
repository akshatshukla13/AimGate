// Starts the database (if needed), the backend and the frontend. Ctrl+C stops what it started.
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MONGODB_URI } from '../backend/src/config.js';
import { startLocalDb } from '../backend/scripts/localDb.js';

const APP = fileURLToPath(new URL('..', import.meta.url));
const children = [];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  children.forEach((c) => c.kill());
  setTimeout(() => process.exit(code), 500);
}
function watch(name, child) {
  children.push(child);
  child.on('error', (error) => { console.error(`${name}: ${error.message}`); stop(1); });
  child.on('exit', (code) => { if (!stopping) { console.error(`${name} stopped (code ${code})`); stop(1); } });
}
const answers = (port) => new Promise((resolve) => {
  const socket = net.connect(port, '127.0.0.1');
  socket.on('connect', () => { socket.destroy(); resolve(true); });
  socket.on('error', () => resolve(false));
});

process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());

const local = /^mongodb:\/\/(127\.0\.0\.1|localhost):27017/.test(MONGODB_URI);
if (local && !await answers(27017)) {
  console.log('Starting the local MongoDB (the first run downloads it, about 600 MB)...');
  watch('MongoDB', await startLocalDb());
  for (let i = 0; i < 60 && !await answers(27017); i += 1) await new Promise((r) => { setTimeout(r, 500); });
}
const run = (folder, ...args) => spawn(process.execPath, args, { cwd: path.join(APP, folder), stdio: 'inherit' });
watch('Backend', run('backend', '--watch', 'src/server.js'));
watch('Frontend', run('frontend', 'node_modules/vite/bin/vite.js'));
