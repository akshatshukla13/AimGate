// A student's progress is a set of small records. Attempts and tests are only ever added; bookmarks,
// notes and settings keep the newest version. So devices can sync in any order and end up the same.
const MAX_BATCH = 500;
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v, max) => (Number.isFinite(v) ? Math.min(max, Math.max(-max, v)) : 0);
const verdict = (v) => (typeof v === 'boolean' ? v : null);
const answer = (v) => (Array.isArray(v) ? v.slice(0, 10).map((x) => str(x, 5)) : typeof v === 'string' ? v.slice(0, 40) : null);

// Rebuilds each value field by field, so nothing unexpected reaches the database.
const CLEAN = {
  attempt: (v) => ({ q: str(v?.q, 120), s: str(v?.s, 80), c: verdict(v?.c), ms: num(v?.ms, 864e5), ...(v?.t ? { t: str(v.t, 60) } : {}) }),
  bookmark: (v) => v === true,
  note: (v) => str(v, 5000),
  setting: (v) => (Array.isArray(v) ? v.slice(0, 4000).map((x) => str(x, 10)) : typeof v === 'number' ? num(v, 1e6) : str(v, 100)),
  // A test the student approved, ready to take. null once deleted.
  plan: (v) => (v === null ? null : {
    name: str(v?.name, 80), minutes: num(v?.minutes, 600), negative: v?.negative !== false, created: num(v?.created, 1e14), reason: str(v?.reason, 300),
    items: (Array.isArray(v?.items) ? v.items : []).slice(0, 100).map((i) => ({ q: str(i?.q, 120), m: num(i?.m, 10) })),
  }),
  test: (v) => ({
    name: str(v?.name, 120), minutes: num(v?.minutes, 1000), ms: num(v?.ms, 864e5), score: num(v?.score, 1000), max: num(v?.max, 1000), ...(v?.plan ? { plan: str(v.plan, 60) } : {}),
    items: (Array.isArray(v?.items) ? v.items : []).slice(0, 100).map((i) => ({
      q: str(i?.q, 120), a: answer(i?.a), c: verdict(i?.c), m: num(i?.m, 10), p: num(i?.p, 10), ms: num(i?.ms, 864e5),
    })),
  }),
};

export function cleanRecord(r, now = Date.now()) {
  if (!r || typeof r.id !== 'string' || r.id.length > 200 || !Object.hasOwn(CLEAN, r.kind) || !r.id.startsWith(`${r.kind}:`) || !Number.isFinite(r.at)) return null;
  // A device with a wrong clock must not be able to block later changes for good.
  return { id: r.id, kind: r.kind, at: Math.min(r.at, now + 6e4), value: CLEAN[r.kind](r.value) };
}

export function addSyncRoute(app, db, requireUser) {
  const records = db.collection('records');
  const users = db.collection('users');

  app.post('/api/sync', requireUser, async (req, res) => {
    const user = req.user._id;
    // Another tab may have switched accounts: never mix two students' progress.
    if (req.body?.user !== user) return res.status(409).json({ message: 'Signed in as someone else' });
    const sent = Array.isArray(req.body.records) ? req.body.records.slice(0, MAX_BATCH) : [];
    const clean = sent.map((r) => cleanRecord(r)).filter(Boolean);
    if (clean.length) {
      await records.bulkWrite(clean.map(({ id, kind, at, value }) => ({
        updateOne: {
          filter: { _id: `${user}|${id}` },
          update: [{ $replaceWith: { $cond: [{ $gt: [{ $ifNull: ['$at', -1] }, at] }, '$$ROOT', { $literal: { _id: `${user}|${id}`, user, id, kind, at, value } }] } }],
          upsert: true,
        },
      })), { ordered: false });
    }
    const { rev } = clean.length
      ? await users.findOneAndUpdate({ _id: user }, { $inc: { rev: 1 } }, { returnDocument: 'after' }) : req.user;
    // Nothing else changed since this device last looked: no need to send everything again.
    const upToDate = req.body.rev === rev - (clean.length ? 1 : 0);
    const all = upToDate ? undefined : await records.find({ user }, { projection: { _id: 0, user: 0 } }).toArray();
    return res.json({ rev, records: all });
  });
}
