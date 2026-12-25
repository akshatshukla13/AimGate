# AimGate: GATE CSE practice app

React frontend, Node (Express) backend, MongoDB. Question text, answers and images all live in the
database `gate_overflow_2027`. Images are stored as binary files in GridFS (`images.files`, `images.chunks`).

## Run

```
cd AimGate/app
npm run setup      # once
npm run dev        # database + backend (5050) + frontend (5173)
npm run import     # in a second terminal: load everything in AimGate/data
```

Open http://localhost:5173. The first `dev` downloads MongoDB (about 600 MB). The program and its data are kept in
`%LOCALAPPDATA%\gate-pyq`, outside OneDrive, because syncing live database files can corrupt them.

To use MongoDB Atlas instead, copy `backend/.env.example` to `backend/.env`, set `MONGODB_URI`, and run the import again.

## Google sign-in

Without it everything works, but progress stays in one browser. To turn it on:

1. Open https://console.cloud.google.com/auth/clients, create or pick a project, and fill in the consent screen
   (user type External; publish it, or add your students as test users).
2. Create a client of type **Web application**. Under *Authorized JavaScript origins* add `http://localhost`,
   `http://localhost:5173` and `http://localhost:5050`, plus the https address once the app is hosted. No redirect address is needed.
3. Copy the client id into `backend/.env` as `GOOGLE_CLIENT_ID=...` and restart `npm run dev`.

The id is public. No client secret is used. Google accepts only `localhost` or an https address, so signing in from a phone
works once the app is hosted, not through `http://<ip>:5050`.

The backend checks Google's token and sets its own cookie (60 days, not readable by scripts, only a hash is stored).
Serve frontend and backend from the same address, otherwise the browser does not send the cookie.

## AI tutor

A chat (Google Gemini) that explains questions, looks at the student's results and drafts tests from the past-year
questions in the database. It never writes questions of its own. A draft reaches the Tests page only when the student presses
Publish. Students must be signed in.

1. Create a key at https://aistudio.google.com/apikey.
2. Put it into `backend/.env` as `GEMINI_API_KEY=...` and restart. The key stays on the server; never commit `.env`.

Optional: `TUTOR_DAILY_LIMIT` (messages per student and day, default 100) and `GEMINI_MODELS` (tried in order when one is
busy; the last one also names chats and suggests messages).

Sent to Google: the chat, the questions it is about, and study results such as weak topics. Not sent: name and email.
On Gemini's free tier Google may use this content to improve its products, and the free limits are shared by all students,
so use a paid key before opening the app to others.

## Protecting the questions

Whatever a student can read on a screen can be copied by hand, on any website. So the aim is that nobody can copy
*everything* quickly or unnoticed:

- The questions live only in MongoDB and in the server's memory. None are in the website's files.
- A question is sent without its answer. The answer comes only when a student checks it or hands in a test.
- Questions, lists and answers are encrypted for the page that asked (`seal.js`): the browser's network tab shows unreadable
  bytes, and a copied request is useless elsewhere. Pictures are not encrypted. Browsers that say they are automated are refused.
- Each account may open 300 different questions a day (`USER_DAILY_QUESTIONS`), a visitor without an account 20
  (`GUEST_DAILY_QUESTIONS`, 0 = must sign in). Answers, pictures and the tutor count too; reopening one is free.
- With Cloudflare Turnstile on, a browser must pass an "are you human?" check after its first 5 questions of the day, and again
  every 60 questions or 4 hours. It runs in the background; only doubtful visitors see a box to tick.
- Known scripts and requests from other websites are refused, and too many requests in a short time are slowed down.
- `npm run readers` lists who opened the most in the last week. `npm run readers -- block someone@example.com` stops an account.

To turn on Turnstile: at https://dash.cloudflare.com open **Turnstile**, *Add widget*, mode **Managed**, hostnames `localhost` and
your website's address. Put the two keys into `backend/.env` as `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` and restart.

When hosting: use https, keep MongoDB private with its own password, set `TRUST_PROXY=1` behind a proxy, put a service
with bot protection in front (Cloudflare's free plan has it), and never upload `AimGate/data`: it holds all
questions and answers as plain files.

## Host on Vercel

`vercel.json` serves the built frontend and `api/index.js` answers `/api`, both on one address. In the Vercel project:

1. Set the Root Directory to `app`.
2. Add `MONGODB_URI` (a hosted database such as MongoDB Atlas), `TRUST_PROXY=1` and the keys you use from `backend/.env.example`.
3. Load the questions from this computer: `npm run import`, with `MONGODB_URI` in `backend/.env` set to the same database.

The burst limits are counted per running copy, so they are looser here than on one server. The daily limits are kept in the database.

## Speed

The server answers from memory and notices a new import within about 10 seconds. The subject and question lists are
compressed once. Scripts are split per page, compressed at build time and kept by the browser. The next question, its figures
and the answer to the option being chosen are fetched ahead. Host the server and the database in the same region, near
the students (for India: Mumbai). `IMAGE_CACHE_MB` (default 64) sets the memory for pictures. `COMPARE_PDF=1` brings back the "Compare with PDF" button; without it the server refuses those page pictures. Limits are counted per server
process, so run one process, or move `guard.js` to a shared store such as Redis first.

## How progress is saved

Every answer, test, bookmark, note and setting is a small record, saved in the browser first and copied to the `records`
collection when signed in. Work done offline or before signing in is added to the account. Answers and tests are only
ever added; for bookmarks, notes and settings the newest change wins. Signing out removes the copy on that device.

## On a phone

Run `npm run build --prefix frontend`, then open `http://<this computer's IP address>:5050` on a phone in the same Wi-Fi
(Windows may ask to allow Node through the firewall). Signing in does not work there, so the visitor limit applies; raise
`GUEST_DAILY_QUESTIONS` in `backend/.env` while testing. Swipe left or right on a question to move between questions.
Phone and computer share progress only when signed in.

## Add a subject

1. Extract it into `AimGate/data/<subject>/` (see `AimGate/README.md`).
2. `npm run import -- <subject>`

Importing again is safe. It updates changed questions, skips unchanged images and removes ones no longer in the data.
The app lists whatever subjects are in the database.

## Layout

| Path | What it does |
| --- | --- |
| `backend/src/importer.js` | JSON and PNG files to MongoDB |
| `backend/src/app.js` | API: subjects, questions, images, reports |
| `backend/src/bank.js` | All questions in memory; which fields may leave the server |
| `backend/src/human.js`, `frontend/src/human.js` | "Are you human?" check |
| `backend/src/seal.js`, `frontend/src/seal.js` | Encrypting questions on the way to the page |
| `backend/src/guard.js` | Daily limits, blocking scripts, security headers |
| `backend/src/auth.js`, `sync.js` | Google sign-in and sessions; saving progress |
| `backend/src/chat.js`, `tutor.js`, `gemini.js` | Tutor: chats, what it knows and may do, calls to Gemini |
| `backend/src/marks.js` | Marks per question where the PDF gives none (GATE's fixed pattern since 2010) |
| `backend/scripts/localDb.js` | Runs the local MongoDB |
| `frontend/src/pages/` | Dashboard, Practice, Problems, Solve, Chat, Tests, Progress, Account |
| `frontend/src/chats.js`, `markdown.js` | Chats in the browser; showing the tutor's answers safely |
| `frontend/src/exam.js` | Past papers, own tests, GATE marking |
| `frontend/src/records.js` | Statistics, weak topics, revision dates |
| `frontend/src/answers.js` | How answers are marked |
| `frontend/src/progress.js`, `account.js` | Progress in the browser; copying it to the account |

`npm test` runs both test suites. `npm run build --prefix frontend` makes a production build, which the backend then serves itself on port 5050.
