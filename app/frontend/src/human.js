// The "are you human?" check (Cloudflare Turnstile). Usually nobody sees it; when Cloudflare is unsure,
// a small box appears at the bottom of the screen. The server says when it is needed.
let script;
function load() {
  script ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = resolve;
    s.onerror = () => { script = null; s.remove(); reject(new Error('The security check could not load. Please check your connection or turn off your ad blocker for this site.')); };
    document.head.append(s);
  });
  return script;
}

function getToken(siteKey) {
  return new Promise((resolve, reject) => {
    const box = document.createElement('div');
    box.className = 'human-check';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Security check');
    const label = document.createElement('p');
    label.textContent = 'Quick check that you are not a robot';
    label.hidden = true;
    const place = document.createElement('div');
    box.append(label, place);
    document.body.append(box);
    let widget;
    let timer;
    const end = (done, value) => { clearTimeout(timer); try { window.turnstile.remove(widget); } catch { /* already gone */ } box.remove(); done(value); };
    const fail = () => { end(reject, new Error('We could not confirm that you are not a robot. Please try again.')); return true; };
    timer = setTimeout(fail, 25000);
    widget = window.turnstile.render(place, {
      sitekey: siteKey, theme: 'dark', appearance: 'interaction-only', retry: 'never',
      callback: (token) => end(resolve, token), 'error-callback': fail, 'timeout-callback': fail, 'unsupported-callback': fail,
      'before-interactive-callback': () => { clearTimeout(timer); label.hidden = false; box.classList.add('shown'); }, // now it waits for the student
    });
  });
}

async function run(siteKey) {
  await load();
  const token = await getToken(siteKey);
  const res = await fetch('/api/human', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || 'The security check failed. Please try again.');
}
let running = null;
/** One check at a time; everyone who needs it waits for the same one. */
export const proveHuman = (siteKey) => { running ||= run(siteKey).finally(() => { running = null; }); return running; };
let quietUntil = 0;
/** Ahead of time, while the student reads. A failure is silent: the check comes back when it is really needed. */
export function proveSoon(siteKey) {
  if (running || Date.now() < quietUntil) return;
  proveHuman(siteKey).catch(() => { quietUntil = Date.now() + 6e4; });
}
