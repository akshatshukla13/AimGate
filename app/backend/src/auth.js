import { createHash, randomBytes } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';

const COOKIE = 'gate_session';
const DAYS = 60;
const hash = (token) => createHash('sha256').update(token).digest('hex');

/** Checks a Google ID token (signature, expiry, audience) and returns who it belongs to. */
export function googleVerifier(clientId) {
  const client = new OAuth2Client(clientId);
  return async (idToken) => (await client.verifyIdToken({ idToken, audience: clientId })).getPayload();
}

function readToken(req) {
  const pair = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  return pair ? pair.slice(COOKIE.length + 1) : '';
}
const cookieOptions = (req) => ({
  httpOnly: true, sameSite: 'lax', path: '/',
  secure: req.secure || req.headers['x-forwarded-proto'] === 'https',
});
export const publicUser = (u) => ({ id: u._id, name: u.name, email: u.email, picture: u.picture });

export function addAuthRoutes(db, { googleClientId, verifyGoogle }) {
  const users = db.collection('users');
  const sessions = db.collection('sessions'); // only a hash of each cookie is kept

  async function currentUser(req) {
    const token = readToken(req);
    if (!token) return null;
    const session = await sessions.findOne({ _id: hash(token), expiresAt: { $gt: new Date() } });
    return session && users.findOne({ _id: session.user });
  }
  // For counting and limits only: who this is, remembered for half a minute to save database work.
  const recent = new Map();
  async function viewerOf(req) {
    const token = readToken(req);
    if (!token) return null;
    const key = hash(token);
    const known = recent.get(key);
    if (known && known.until > Date.now()) return known.user;
    const user = await currentUser(req);
    if (recent.size > 5000) recent.clear();
    if (user) recent.set(key, { user: { _id: user._id, blocked: user.blocked }, until: Date.now() + 3e4 }); else recent.delete(key);
    return user;
  }
  const requireUser = async (req, res, next) => {
    req.user = await currentUser(req);
    if (!req.user) return res.status(401).json({ message: 'Please sign in' });
    return next();
  };

  function addTo(app) {
    app.get('/api/me', async (req, res) => {
      const user = await currentUser(req);
      res.set('Cache-Control', 'no-store').json({ user: user && publicUser(user), googleClientId: googleClientId || null });
    });

    app.post('/api/auth/google', async (req, res) => {
      if (!googleClientId) return res.status(503).json({ message: 'Google sign-in is not set up on this server' });
      const credential = req.body?.credential;
      if (typeof credential !== 'string' || !credential) return res.status(400).json({ message: 'Missing Google credential' });
      let who;
      try { who = await verifyGoogle(credential); } catch { return res.status(401).json({ message: 'Google did not confirm this sign-in. Please try again.' }); }
      if (!who?.sub || !who.email_verified) return res.status(401).json({ message: 'This Google account has no verified email' });
      const _id = `google-${who.sub}`; // the email can change, sub never does
      const user = await users.findOneAndUpdate({ _id }, {
        $set: { email: who.email, name: who.name || who.email, picture: who.picture || '', lastLoginAt: new Date() },
        $setOnInsert: { createdAt: new Date(), rev: 0 },
      }, { upsert: true, returnDocument: 'after' });
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + DAYS * 864e5);
      await sessions.insertOne({ _id: hash(token), user: _id, createdAt: new Date(), expiresAt });
      res.cookie(COOKIE, token, { ...cookieOptions(req), expires: expiresAt });
      return res.json({ user: publicUser(user) });
    });

    app.post('/api/auth/logout', async (req, res) => {
      recent.delete(hash(readToken(req)));
      await sessions.deleteOne({ _id: hash(readToken(req)) });
      res.clearCookie(COOKIE, cookieOptions(req)).json({ message: 'Signed out' });
    });

    app.delete('/api/me', requireUser, async (req, res) => {
      const user = req.user._id;
      recent.forEach((r, key) => { if (r.user._id === user) recent.delete(key); });
      // The daily counters stay until they expire, so deleting an account does not reset its limits.
      await Promise.all(['records', 'chats'].map((name) => db.collection(name).deleteMany({ user })));
      await sessions.deleteMany({ user });
      await users.deleteOne({ _id: user });
      res.clearCookie(COOKIE, cookieOptions(req)).json({ message: 'Account deleted' });
    });
  }
  return { addTo, requireUser, viewerOf };
}
