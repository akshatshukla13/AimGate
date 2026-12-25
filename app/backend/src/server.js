import { createApp } from './app.js';
import { createBank } from './bank.js';
import { COMPARE_PDF, IMAGE_CACHE_MB, MONGODB_DB, PORT } from './config.js';
import { connect, ensureIndexes } from './db.js';

try {
  const store = await connect();
  await ensureIndexes(store.db);
  const bank = createBank(store, { imageCacheMb: IMAGE_CACHE_MB, comparePdf: COMPARE_PDF });
  const { list } = await bank.get(); // before the first visitor
  createApp(store, { bank }).listen(PORT, (error) => {
    if (error) throw error;
    console.log(`Backend on http://localhost:${PORT} (database ${MONGODB_DB}, ${list.length} questions in memory)`);
  });
} catch (error) {
  console.error('Could not start:', error.message);
  process.exit(1);
}
