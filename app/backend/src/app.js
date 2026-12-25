import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import express from 'express';
import { addAuthRoutes, googleVerifier } from './auth.js';
import { createBank } from './bank.js';
import { addChatRoutes } from './chat.js';
import { GEMINI_API_KEY, GEMINI_MODELS, GOOGLE_CLIENT_ID, COMPARE_PDF, IMAGE_CACHE_MB, LIMITS, TRUST_PROXY, TURNSTILE, TUTOR_DAILY_LIMIT } from './config.js';
import { geminiClient } from './gemini.js';
import { createGuard, securityHeaders } from './guard.js';
import { turnstile } from './human.js';
import { pageKey, seal } from './seal.js';
import { addSyncRoute } from './sync.js';

const DIST = fileURLToPath(new URL('../../frontend/dist', import.meta.url));
const TYPES = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const idList = (value) => (typeof value === 'string' ? [...new Set(value.split(',').filter(Boolean))].slice(0, 100) : []);
const text = (value) => (typeof value === 'string' ? value.trim().slice(0, 200) : '');

export function createApp(store, {
  googleClientId = GOOGLE_CLIENT_ID, verifyGoogle = googleVerifier(googleClientId), gemini = GEMINI_API_KEY ? geminiClient({ key: GEMINI_API_KEY }) : null,
  dailyLimit = TUTOR_DAILY_LIMIT, firstPartMs = 7000, limits = LIMITS, human = turnstile(TURNSTILE), bank = createBank(store, { imageCacheMb: IMAGE_CACHE_MB, comparePdf: COMPARE_PDF }),
} = {}) {
  const { db } = store;
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', TRUST_PROXY); // whose word about the visitor's address counts
  app.use(securityHeaders(human));
  app.use(compression());

  const auth = addAuthRoutes(db, { googleClientId, verifyGoogle });
  const guard = createGuard(db, { limits, viewerOf: auth.viewerOf, human });
  app.use('/api', guard.middleware);
  app.use('/api/sync', express.json({ limit: '4mb' }));
  app.use(express.json({ limit: '20kb' }));
  app.post('/api/human', guard.prove);
  auth.addTo(app);
  addSyncRoute(app, db, auth.requireUser);
  addChatRoutes(app, { db, bank, open: guard.open }, auth.requireUser, { gemini, models: GEMINI_MODELS, dailyLimit, firstPartMs });

  app.get('/api/health', async (_req, res) => {
    await db.command({ ping: 1 });
    res.json({ status: 'ok' });
  });

  // Ready-made and compressed once. Browsers use their copy at once and refresh it in the background.
  const ready = (pick) => async (req, res) => {
    const { body, br, etag } = pick(await bank.get());
    res.set({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=300, stale-while-revalidate=86400', ETag: etag });
    res.vary('Accept-Encoding');
    if (req.fresh) return res.status(304).end();
    if (!req.acceptsEncodings('br')) return res.send(body);
    return res.set('Content-Encoding', 'br').send(br);
  };
  app.get('/api/subjects', ready((b) => b.subjectsFile));
  // One short line per question, without its text: enough to build tests and statistics in the browser.
  app.get('/api/catalog', ready((b) => b.catalogFile));

  // Without the page's key there is nothing to read here. Tests, with limits off, may ask in plain text.
  app.use(['/api/questions', '/api/answers'], (req, res, next) => {
    req.page = pageKey(req.get('x-page'));
    if (limits && !req.page) return res.status(400).json({ message: 'Please reload the page.' });
    if (limits && req.page.automated) return res.status(403).json({ message: 'Automated browsers are not allowed. Please open the site in a normal browser.' });
    return next();
  });
  const deliver = async (req, res, value) => {
    res.set('Cache-Control', 'no-store');
    if (req.viewer.checkSoon) res.set('X-Human', human.siteKey);
    if (!req.page) return res.json(value);
    return res.type('application/octet-stream').send(await seal(value, req.page));
  };

  // Every matching id in order. The client pages through it and uses it for previous/next.
  app.get('/api/questions/ids', async (req, res) => { await deliver(req, res, await bank.ids(req.query)); });

  const pick = async (value) => { const { byId } = await bank.get(); return idList(value).map((id) => byId.get(id)).filter(Boolean); };
  app.get('/api/questions/batch', async (req, res) => {
    const found = await pick(req.query.ids);
    if (!await guard.open(req.viewer, found.map((q) => q._id), 'listed')) return guard.refuse(req, res);
    return deliver(req, res, found.map(bank.row));
  });
  app.get('/api/questions/full', async (req, res) => {
    const found = await pick(req.query.ids);
    if (!await guard.open(req.viewer, found.map((q) => q._id))) return guard.refuse(req, res);
    return deliver(req, res, found.map(bank.askOnly));
  });
  app.get('/api/questions/:id', async (req, res) => {
    const q = (await bank.get()).byId.get(req.params.id);
    if (!q) return res.status(404).json({ message: 'Question not found' });
    if (!await guard.open(req.viewer, [q._id])) return guard.refuse(req, res);
    return deliver(req, res, bank.askOnly(q));
  });
  // Answers travel separately, only when a student checks one or hands in a test.
  app.get('/api/answers', async (req, res) => {
    const found = await pick(req.query.ids);
    if (!await guard.open(req.viewer, found.map((q) => q._id))) return guard.refuse(req, res);
    return deliver(req, res, Object.fromEntries(found.map((q) => [q._id, bank.answerOnly(q)])));
  });

  app.get('/api/images/:subject/:file', async (req, res) => {
    const file = `${req.params.subject}/${req.params.file}`;
    const { owner, files } = await bank.get();
    const info = files.get(file);
    const q = owner.get(file);
    if (!info || !q) return res.status(404).json({ message: 'Image not found' });
    // A picture counts as its question. In a list the small picture comes with the row.
    if (!await guard.open(req.viewer, [q._id], q.thumbnail === file ? 'listed' : 'seen')) return guard.refuse(req, res);
    res.set({ 'Content-Type': info.metadata.contentType, 'Cache-Control': 'private, max-age=86400', ETag: `"${info.metadata.sha256}"` });
    if (req.fresh) return res.status(304).end();
    return res.send(await bank.picture(file));
  });

  app.post('/api/reports', async (req, res) => {
    const questionId = text(req.body?.questionId);
    const reason = text(req.body?.reason);
    const details = typeof req.body?.details === 'string' ? req.body.details.trim().slice(0, 2000) : '';
    if (!reason && !details) return res.status(400).json({ message: 'Choose a reason or describe the problem' });
    if (!(await bank.get()).byId.has(questionId)) return res.status(404).json({ message: 'Question not found' });
    await db.collection('reports').insertOne({ questionId, reason, details, status: 'open', createdAt: new Date() });
    return res.status(201).json({ message: 'Report saved' });
  });

  app.use('/api', (_req, res) => res.status(404).json({ message: 'Not found' }));

  if (existsSync(DIST)) {
    // File names under /assets change with their content, so browsers may keep them for good.
    app.use('/assets', (req, res, next) => { // the build made a small .br copy of each script and style
      const type = TYPES[path.extname(req.path)];
      if (type && req.acceptsEncodings('br') && /^\/[\w.-]+$/.test(req.path) && existsSync(path.join(DIST, 'assets', `${req.path}.br`))) {
        res.set({ 'Content-Type': type, 'Content-Encoding': 'br' });
        res.vary('Accept-Encoding');
        req.url = `${req.path}.br`;
      }
      next();
    }, express.static(path.join(DIST, 'assets'), { immutable: true, maxAge: '1y', index: false }), (_req, res) => res.status(404).end());
    const fresh = { setHeaders: (res) => res.set('Cache-Control', 'no-cache') };
    app.use(express.static(DIST, fresh));
    app.use((req, res, next) => (req.method === 'GET' ? res.set('Cache-Control', 'no-cache').sendFile(path.join(DIST, 'index.html')) : next()));
  }

  app.use((error, _req, res, _next) => {
    const status = error.status || 500;
    if (status >= 500) console.error(error);
    if (res.headersSent) { res.destroy(); return; }
    res.status(status).json({ message: status >= 500 ? 'Something went wrong on the server' : 'Bad request' });
  });
  return app;
}
