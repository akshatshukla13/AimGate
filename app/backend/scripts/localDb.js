// Runs a private MongoDB on this computer. Program and data live in
// %LOCALAPPDATA%/gate-pyq, outside OneDrive: syncing live database files corrupts them.
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoBinary } from 'mongodb-memory-server-core';

export const HOME = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'gate-pyq');
export const binary = () => MongoBinary.getPath({ version: '7.0.14', downloadDir: path.join(HOME, 'mongodb') });

export async function startLocalDb() {
  const dbPath = path.join(HOME, 'data');
  await mkdir(dbPath, { recursive: true });
  return spawn(await binary(), ['--dbpath', dbPath, '--port', '27017', '--bind_ip', '127.0.0.1', '--quiet',
    '--logpath', path.join(HOME, 'mongod.log')], { stdio: 'ignore' });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = await startLocalDb();
  console.log('MongoDB on mongodb://127.0.0.1:27017 (Ctrl+C to stop)');
  db.on('exit', (code) => process.exit(code ?? 0));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => db.kill());
}
