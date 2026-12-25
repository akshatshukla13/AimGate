// node scripts/importSubject.js compiler-design [more-subjects]   (no name = everything in AimGate/data)
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect, ensureIndexes } from '../src/db.js';
import { importSubject } from '../src/importer.js';

const DATA = fileURLToPath(new URL('../../../data', import.meta.url));
const wanted = process.argv.slice(2);
const slugs = wanted.length ? wanted : await readdir(DATA);
const store = await connect();
try {
  await ensureIndexes(store.db);
  for (const slug of slugs) console.log(await importSubject(store, path.join(DATA, path.basename(slug))));
} finally {
  await store.client.close();
}
