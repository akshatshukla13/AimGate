// Slows down anyone who tries to copy the questions. What a student can read can always be copied by hand;
// this makes copying everything slow, tied to an account, and visible (npm run readers).
import { createHash } from 'node:crypto';

const DAY = 864e5;
// With Turnstile on: this much is open before the first check (it runs meanwhile), and one passed check lasts this long.
const FREE = { seen: 5, listed: 100 };
const PROOF = { questions: 60, ms: 4 * 36e5 };
const today = () => new Date().toISOString().slice(0, 10);
const SCRIPTS = /curl|wget|python|scrapy|httpx|aiohttp|libwww|java\/|okhttp|go-http|node-fetch|axios|postman|insomnia|phantom|headlesschrome|selenium|puppeteer|playwright|bot\b|crawler|spider/i;

/** One address: for IPv6 the whole /64, because one home or server owns all of it. */
export function addressKey(ip = '') {
  const v4 = ip.replace(/^::ffff:/i, '');
  if (!v4.includes(':')) return v4;
  const [head, tail] = v4.split('::');
  const left = head.split(':').filter(Boolean);
  const right = tail === undefined ? [] : tail.split(':').filter(Boolean);
  return [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right].slice(0, 4).map((x) => x.toLowerCase().replace(/^0+(?=.)/, '')).join(':');
}

/** Allows short bursts and a steady rate after that. */
export function bucket(size, perSecond) {
  const all = new Map();
  return (key, cost = 1, now = Date.now()) => {
    if (all.size > 2e4) all.forEach((b, k) => { if (b.left + ((now - b.at) / 1000) * perSecond >= size) all.delete(k); });
    const b = all.get(key) || { left: size, at: now };
    b.left = Math.min(size, b.left + ((now - b.at) / 1000) * perSecond);
    b.at = now;
    all.set(key, b);
    if (b.left < cost) return false;
    b.left -= cost;
    return true;
  };
}

/** limits: { user: {seen, listed}, guest: {seen, listed} } per day, or false to switch everything here off (tests). */
export function createGuard(db, { limits, viewerOf, human = null }) {
  const views = db.collection('views');
  let day = '';
  let known = new Map(); // viewer -> promise of what they opened today
  const perViewer = bucket(300, 6);
  const perAddress = bucket(1500, 40);
  const signIns = bucket(20, 0.2);
  const reports = bucket(10, 0.01);

  function record(viewer) {
    if (day !== today()) { day = today(); known = new Map(); }
    if (!known.has(viewer.id)) {
      const p = views.findOne({ _id: `${day}|${viewer.id}` }).then((d) => ({ seen: new Set(d?.seen), listed: new Set(d?.listed) }));
      p.catch(() => known.delete(viewer.id));
      known.set(viewer.id, p);
    }
    return known.get(viewer.id);
  }
  async function save(viewer, what, ids, on) {
    const change = () => views.updateOne({ _id: `${on}|${viewer.id}` }, { $addToSet: { [what]: { $each: ids } }, $setOnInsert: { viewer: viewer.id, day: on, expiresAt: new Date(Date.now() + 8 * DAY) } }, { upsert: true });
    try { await change(); } catch (error) { if (error.code === 11000) await change(); else throw error; }
  }
  /** Counts different questions, so going back to one costs nothing. False when it would pass today's limit. */
  async function open(viewer, ids, what = 'seen', { check = true } = {}) {
    if (!limits) return true;
    const had = await record(viewer);
    const fresh = [...new Set(ids)].filter((id) => !had[what].has(id) && !(what === 'listed' && had.seen.has(id)));
    if (!fresh.length) return true;
    const on = day;
    viewer.unproven = false;
    if (had[what].size + fresh.length > limits[viewer.user ? 'user' : 'guest'][what]) {
      if (viewer.user && !had.told) { had.told = true; console.warn(`Reader ${viewer.id} reached today's limit (${what})`); views.updateOne({ _id: `${on}|${viewer.id}` }, { $set: { [`over.${what}`]: true } }).catch(() => {}); }
      return false;
    }
    if (human && check) {
      const { proof } = had;
      const proven = proof && proof.until > Date.now() && proof.left > 0;
      if (!proven && had[what].size + fresh.length > FREE[what]) { viewer.unproven = true; return false; }
      if (proven && what === 'seen') proof.left -= fresh.length;
      viewer.checkSoon = !proven || proof.left < 20; // so the next check is done before it is needed
    }
    fresh.forEach((id) => had[what].add(id));
    save(viewer, what, fresh, on).catch((e) => console.error('Reader log:', e.message)); // nobody waits for this
    return true;
  }
  /** The browser sent a Turnstile token. */
  async function prove(req, res) {
    if (!human || !limits) return res.json({ ok: true });
    const token = req.body?.token;
    if (typeof token !== 'string' || !token || token.length > 2048) return res.status(400).json({ message: 'Missing token' });
    const passed = await human.verify(token);
    if (passed === false) return res.status(403).json({ message: 'We could not confirm that you are not a robot. Please try again.' });
    // Cloudflare not reachable: students should not be locked out, so a small allowance.
    (await record(req.viewer)).proof = { until: Date.now() + PROOF.ms, left: passed ? PROOF.questions : 20 };
    return res.json({ ok: true });
  }
  const refuse = (req, res) => (req.viewer.unproven ? res.status(403).set('Cache-Control', 'no-store').json({ message: 'A quick security check is needed.', siteKey: human.siteKey }) : res.status(429).set('Cache-Control', 'no-store').json(req.viewer.user
    ? { message: 'You have reached today\'s reading limit. It opens again tomorrow. Questions you opened today still work.' }
    : { message: 'Sign in for free to keep going. Without an account only a few questions a day are open.', signIn: true }));

  async function middleware(req, res, next) {
    if (req.path === '/health') return next();
    res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'Cross-Origin-Resource-Policy': 'same-origin' });
    const address = addressKey(req.ip);
    if (limits) {
      // Browsers say where a request comes from: other websites may not use these addresses.
      const from = req.get('sec-fetch-site');
      if (from && from !== 'same-origin') return res.status(403).json({ message: 'Open this through the website' });
      const agent = req.get('user-agent') || '';
      if (!agent || SCRIPTS.test(agent)) return res.status(403).json({ message: 'Automated access is not allowed' });
    }
    const user = await viewerOf(req);
    if (user?.blocked) return res.status(403).json({ message: 'This account is blocked. Please contact us.' });
    // An address is personal data, so only its hash is kept.
    req.viewer = { id: user ? user._id : `guest-${createHash('sha256').update(address).digest('hex').slice(0, 16)}`, user: Boolean(user) };
    if (limits) {
      const cost = req.path.startsWith('/images/') ? 0.2 : 1;
      const fine = perAddress(address, cost) && perViewer(req.viewer.id, cost)
        && (req.path !== '/auth/google' || signIns(address)) && (req.path !== '/reports' || reports(req.viewer.id));
      if (!fine) return res.status(429).set('Retry-After', '10').json({ message: 'Too many requests. Please wait a few seconds.' });
    }
    return next();
  }
  return { middleware, open, prove, refuse };
}

/** For every page: no framing, no foreign scripts, no guessing of file types. */
export const securityHeaders = (turnstile) => (req, res, next) => {
  const cloudflare = turnstile ? ' https://challenges.cloudflare.com' : '';
  const google = 'https://accounts.google.com/gsi/';
  res.set({
    'Content-Security-Policy': ["default-src 'self'", `script-src 'self' ${google}client${cloudflare}`, `style-src 'self' 'unsafe-inline' ${google}style`, `connect-src 'self' ${google}`, `frame-src ${google}${cloudflare}`,
      "img-src 'self' data: https://*.googleusercontent.com", "font-src 'self' data:", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; '),
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups', // Google's sign-in window needs the popups
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
};
