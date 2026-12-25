import { randomUUID } from 'node:crypto';
import { GeminiError } from './gemini.js';
import { marksOf } from './marks.js';
import { DECLARATIONS, MAX_ITEMS, openTutor, usable } from './tutor.js';

const ID = /^[\w-]{8,64}$/;
const MAX_TEXT = 6000;
const HISTORY = 24; // messages sent along
const MAX_MESSAGES = 300;
const REST = 15 * 6e4; // how long a busy model is left alone
const ROUNDS = 8; // tool calls in a row
const STATUS = { get_progress: 'Looking at your results', search_questions: 'Searching the question bank', get_question: 'Reading the question', propose_test: 'Putting your test together' };
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const today = () => new Date().toISOString().slice(0, 10);

const draftNote = (d) => `(App note: the draft "${d.name}" now has ${d.items.length} questions, ${d.minutes} minutes, negative marking ${d.negative ? 'on' : 'off'}, and is ${d.published ? 'published to the student\'s tests' : 'not published'}.)`;

export function addChatRoutes(app, { db, bank, open }, requireUser, { gemini, models, dailyLimit, firstPartMs }) {
  const chats = db.collection('chats');
  const usage = db.collection('usage');
  const busy = new Set();
  const downUntil = new Map(); // models that were busy a moment ago
  const mine = (req) => ({ _id: `${req.user._id}|${req.params.id}`, user: req.user._id });
  const needId = (req, res, next) => (ID.test(req.params.id) ? next() : res.status(400).json({ message: 'Bad chat id' }));
  const usedToday = async (user) => (await usage.findOne({ _id: `${user}|${today()}` }))?.n || 0;

  app.get('/api/tutor', requireUser, async (req, res) => {
    if (!gemini) return res.json({ enabled: false });
    const tutor = await openTutor(db, bank, req.user._id);
    return res.json({ enabled: true, ideas: tutor.ideas(), left: Math.max(0, dailyLimit - await usedToday(req.user._id)) });
  });

  app.get('/api/chats', requireUser, async (req, res) => {
    const docs = await chats.find({ user: req.user._id }, { projection: { id: 1, title: 1, updatedAt: 1 } }).sort({ updatedAt: -1 }).limit(500).toArray();
    res.json(docs.map(({ id, title, updatedAt }) => ({ id, title, updatedAt })));
  });
  app.get('/api/chats/:id', requireUser, needId, async (req, res) => {
    const chat = await chats.findOne(mine(req), { projection: { _id: 0, user: 0 } });
    return chat ? res.json(chat) : res.status(404).json({ message: 'Chat not found' });
  });
  app.patch('/api/chats/:id', requireUser, needId, async (req, res) => {
    const title = text(req.body?.title, 80);
    if (!title) return res.status(400).json({ message: 'Give the chat a name' });
    const { matchedCount } = await chats.updateOne(mine(req), { $set: { title, named: 'student' } });
    return matchedCount ? res.json({ title }) : res.status(404).json({ message: 'Chat not found' });
  });
  app.delete('/api/chats/:id', requireUser, needId, async (req, res) => {
    await chats.deleteOne(mine(req));
    res.json({ message: 'Chat deleted' });
  });

  // The student's own changes to a draft: name, time, marking, questions, and whether it is published.
  app.patch('/api/chats/:id/drafts/:draft', requireUser, needId, async (req, res) => {
    const wanted = [...new Map((Array.isArray(req.body?.items) ? req.body.items : []).slice(0, MAX_ITEMS).filter((i) => typeof i?.q === 'string').map((i) => [i.q, i])).keys()];
    const { byId } = await bank.get();
    const known = new Map(wanted.map((id) => [id, byId.get(id)]).filter(([, q]) => usable(q)));
    const items = wanted.filter((id) => known.has(id)).map((id) => ({ q: id, m: marksOf(known.get(id)) || 1 }));
    const name = text(req.body?.name, 80);
    if (!items.length || !name) return res.status(400).json({ message: 'A test needs a name and at least one question' });
    const minutes = Math.min(600, Math.max(1, Math.round(Number(req.body.minutes)) || 1));
    const set = { name, minutes, negative: req.body.negative !== false, items, published: req.body.published === true };
    const done = await chats.updateOne({ ...mine(req), 'messages.draft.id': req.params.draft }, { $set: Object.fromEntries(Object.entries(set).map(([k, v]) => [`messages.$[m].draft.${k}`, v])) }, { arrayFilters: [{ 'm.draft.id': req.params.draft }] });
    return done.matchedCount ? res.json({ id: req.params.draft, ...set }) : res.status(404).json({ message: 'Draft not found' });
  });

  async function questionNote(tutor, id) {
    const q = await tutor.tools.get_question({ id });
    return q.error ? null : `(App note: the student is asking about this question.)\n${JSON.stringify(q)}`;
  }
  async function picture(id) {
    const q = (await bank.get()).byId.get(id);
    if (!q || !(q.images.length || q.showOriginal)) return null;
    return { inlineData: { mimeType: 'image/png', data: (await bank.picture(q.screenshot)).toString('base64') } };
  }
  async function contentsFor(messages, tutor) {
    let recent = messages.slice(-HISTORY);
    while (recent.length && recent[0].role !== 'user') recent = recent.slice(1);
    const contents = [];
    let notes = [];
    for (const m of recent) {
      if (m.role === 'user') {
        const parts = [];
        if (m.question) {
          const note = await questionNote(tutor, m.question);
          if (note) notes.push(note);
          if (m === recent.at(-1)) { const image = await picture(m.question).catch(() => null); if (image) parts.push(image); }
        }
        parts.push({ text: [...notes, m.text].join('\n\n') });
        notes = [];
        // Two student messages in a row (the reply failed in between) become one turn.
        if (contents.at(-1)?.role === 'user') contents.at(-1).parts.push(...parts); else contents.push({ role: 'user', parts });
      } else {
        if (m.text) contents.push({ role: 'model', parts: [{ text: m.text }] });
        if (m.draft) notes.push(draftNote(m.draft));
      }
    }
    return contents;
  }

  /** One reply: text and tool calls in turns until the model stops calling tools. */
  async function answer(messages, tutor, signal, send) {
    const contents = await contentsFor(messages, tutor);
    const out = { text: '', draft: null };
    const order = models.filter((m, i) => i === models.length - 1 || !(downUntil.get(m) > Date.now()));
    let at = 0;
    for (let round = 0; round < ROUNDS; round += 1) {
      const parts = [];
      const body = {
        systemInstruction: { parts: [{ text: tutor.prompt }] }, contents,
        tools: [{ functionDeclarations: DECLARATIONS }],
        toolConfig: { functionCallingConfig: { mode: round === ROUNDS - 1 ? 'NONE' : 'AUTO' } },
        generationConfig: { thinkingConfig: { thinkingLevel: 'low' } },
      };
      for (;;) {
        // A busy model may accept the request and then say nothing, so waiting has a limit.
        const last = at === order.length - 1;
        const slow = new AbortController();
        const timer = setTimeout(() => slow.abort(), last ? firstPartMs * 3 : firstPartMs);
        try {
          for await (const part of gemini.stream(order[at], body, AbortSignal.any([signal, slow.signal]))) {
            clearTimeout(timer);
            parts.push(part);
            if (part.text && !part.thought) {
              const gap = out.text && parts.filter((p) => p.text && !p.thought).length === 1 && !/\s$/.test(out.text) ? '\n\n' : '';
              out.text += gap + part.text;
              send({ type: 'text', text: gap + part.text });
            }
          }
          break;
        } catch (error) {
          const busyModel = slow.signal.aborted || !(error instanceof GeminiError) || [404, 429, 500, 502, 503, 504].includes(error.status);
          if (signal.aborted || !busyModel) throw error;
          console.warn(`Gemini ${order[at]}: ${slow.signal.aborted ? 'no answer in time' : `${error.status || ''} ${(error.detail || error.message).slice(0, 200)}`}`);
          if (!last) downUntil.set(order[at], Date.now() + REST);
          if (last || parts.length) throw error;
          at += 1;
          // Signatures belong to the model that wrote them; this is Google's value for steps from elsewhere.
          contents.forEach((c) => c.parts.forEach((p) => { if (p.thoughtSignature) p.thoughtSignature = 'skip_thought_signature_validator'; }));
        } finally { clearTimeout(timer); }
      }
      const calls = parts.filter((p) => p.functionCall);
      if (!calls.length) return out;
      contents.push({ role: 'model', parts });
      const replies = [];
      for (const { functionCall: { id, name, args } } of calls) {
        send({ type: 'status', text: STATUS[name] || 'Working' });
        let response = Object.hasOwn(tutor.tools, name) ? await tutor.tools[name](args) : { error: 'No such tool' };
        if (response.draft) { out.draft = response.draft; send({ type: 'draft', draft: response.draft }); response = response.reply; }
        replies.push({ functionResponse: { ...(id ? { id } : {}), name, response } });
      }
      contents.push({ role: 'user', parts: replies });
    }
    return out;
  }

  async function extras(question, reply) {
    const schema = { type: 'object', properties: { title: { type: 'string' }, suggestions: { type: 'array', items: { type: 'string' } } }, required: ['title', 'suggestions'] };
    const found = await gemini.json(models.at(-1), `A student preparing for the GATE computer science exam is chatting with a tutor in an app that can also draft tests.
Give "title": a name for this chat, 2 to 5 words, no quotes or full stop.
Give "suggestions": 3 different things the student may want to send next, written as the student, under 9 words each. Make them specific to this conversation; include making or changing a test where it fits. Every test already uses only past-year GATE questions, so suggest neither that nor invented questions. Never suggest publishing or starting a test; buttons do that. If the tutor asked something, suggest answers.

Student: ${question.slice(0, 1500)}
Tutor: ${reply.text.slice(0, 3000)}${reply.draft ? `\n[The tutor showed a draft test "${reply.draft.name}" that the student can edit and publish with a button]` : ''}`, schema, AbortSignal.timeout(12000));
    return { title: text(found.title, 60), suggestions: (Array.isArray(found.suggestions) ? found.suggestions : []).map((s) => text(s, 120)).filter(Boolean).slice(0, 3) };
  }

  app.post('/api/chats/:id/messages', requireUser, needId, async (req, res) => {
    if (!gemini) return res.status(503).json({ message: 'The tutor is not set up on this server' });
    const user = req.user._id;
    const key = mine(req)._id;
    const said = text(req.body?.text, MAX_TEXT);
    if (!said) return res.status(400).json({ message: 'Write a message first' });
    if (busy.has(key)) return res.status(409).json({ message: 'This chat is still answering' });
    busy.add(key);
    try {
      const existing = await chats.findOne(mine(req));
      let messages = existing?.messages || [];
      if (req.body.replace) { // edit or ask again: drop that message and what came after
        const at = messages.findIndex((m) => m.id === req.body.replace && m.role === 'user');
        if (at >= 0) messages = messages.slice(0, at);
      }
      if (messages.length >= MAX_MESSAGES) return res.status(400).json({ message: 'This chat is very long. Please start a new one.' });
      const count = await usage.findOneAndUpdate({ _id: `${user}|${today()}` }, { $inc: { n: 1 }, $setOnInsert: { user, expiresAt: new Date(Date.now() + 3 * 864e5) } }, { upsert: true, returnDocument: 'after' });
      if (count.n > dailyLimit) return res.status(429).json({ message: `You have used today's ${dailyLimit} tutor messages. More tomorrow.` });

      const asked = { id: randomUUID(), role: 'user', text: said, at: Date.now(), ...(typeof req.body.question === 'string' && req.body.question ? { question: req.body.question.slice(0, 120) } : {}) };
      messages = [...messages, asked];
      const firstName = existing?.title || said.replace(/\s+/g, ' ').slice(0, 48);
      await chats.updateOne({ _id: key }, { $set: { messages, updatedAt: new Date(), title: firstName }, $setOnInsert: { user, id: req.params.id, createdAt: new Date(), named: 'draft' } }, { upsert: true });

      const stop = new AbortController();
      res.on('close', () => { if (!res.writableEnded) stop.abort(); });
      res.set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
      const send = (event) => { if (!res.destroyed) res.write(`${JSON.stringify(event)}\n`); };
      send({ type: 'start', id: asked.id, title: firstName });
      // Kept outside answer(), so what was already written survives Stop or an error.
      const partial = { text: '', draft: null };
      const relay = (e) => { if (e.type === 'text') partial.text += e.text; if (e.type === 'draft') partial.draft = e.draft; send(e); };
      let failure = null;
      try {
        await answer(messages, await openTutor(db, bank, user, open), stop.signal, relay);
        if (!partial.text && !partial.draft) throw new GeminiError(500, 'empty answer');
      } catch (error) {
        failure = error;
        if (!stop.signal.aborted) console.error('Tutor:', error.status || '', error.detail || error);
      }
      const reply = { id: randomUUID(), role: 'model', text: partial.text, at: Date.now(), ...(partial.draft ? { draft: partial.draft } : {}), ...(failure ? { stopped: true } : {}) };
      if (reply.text || reply.draft) await chats.updateOne({ _id: key }, { $push: { messages: reply }, $set: { updatedAt: new Date() } });
      if (failure) {
        send({ type: 'error', message: failure instanceof GeminiError ? failure.message : 'The tutor could not answer just now. Please try again.', reply: reply.text || reply.draft ? reply : null });
        return res.end();
      }
      send({ type: 'message', message: reply, left: Math.max(0, dailyLimit - count.n) });
      const more = await extras(said, reply).catch((error) => { console.warn('Tutor suggestions:', error.detail || error.message); return null; });
      if (more) {
        await chats.updateOne({ _id: key, 'messages.id': reply.id }, { $set: { 'messages.$.suggestions': more.suggestions } });
        // Only a chat nobody named gets the automatic name, and only once.
        const renamed = more.title && await chats.updateOne({ _id: key, named: 'draft' }, { $set: { title: more.title, named: 'auto' } });
        send({ type: 'extras', id: reply.id, suggestions: more.suggestions, title: renamed?.modifiedCount ? more.title : undefined });
      }
      return res.end();
    } finally { busy.delete(key); }
  });
}
