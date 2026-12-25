// On Vercel this file answers every /api request. Elsewhere backend/src/server.js runs the same app.
import { createApp } from '../backend/src/app.js';
import { connect, ensureIndexes } from '../backend/src/db.js';

async function start() {
  const store = await connect();
  await ensureIndexes(store.db);
  return createApp(store);
}

let starting = null; // kept for as long as Vercel keeps this copy running

export default async function handler(req, res) {
  try {
    starting ||= start();
    const app = await starting;
    app(req, res);
  } catch (error) {
    starting = null; // try again on the next request
    console.error('Could not start:', error.message);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ message: 'The server is starting. Please try again in a moment.' }));
  }
}
