// Cloudflare Turnstile: asks Cloudflare whether the token a browser sent comes from a real visitor.
const CHECK = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** null (switched off) unless both keys are set. */
export function turnstile({ siteKey, secret, url = CHECK }) {
  if (!siteKey || !secret) return null;
  return {
    siteKey,
    /** true, false, or null when Cloudflare cannot be reached. */
    async verify(token) {
      try {
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret, response: token }), signal: AbortSignal.timeout(8000) });
        const body = await res.json();
        if (body.success) return true;
        const codes = body['error-codes'] || [];
        if (codes.some((c) => /secret/.test(c))) console.error('Turnstile: TURNSTILE_SECRET_KEY is wrong');
        return codes.includes('internal-error') ? null : false;
      } catch (error) { console.warn('Turnstile:', error.message); return null; }
    },
  };
}
