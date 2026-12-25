// Questions and answers leave the server encrypted for the one page that asked. The network tab, copied requests
// and logs show unreadable bytes; the key to open them exists only inside that open page and is never sent.
import { promisify } from 'node:util';
import { deflateRaw } from 'node:zlib';
import nacl from 'tweetnacl';

const deflate = promisify(deflateRaw);
const mine = nacl.box.keyPair(); // new at every start
const shared = new Map(); // page key -> shared key; working one out takes a moment

/** The page's key from the request header "<key>.<flags>" (z: can unpack, a: automated browser); null when missing or wrong. */
export function pageKey(header) {
  const [, key, flags] = /^([A-Za-z0-9+/]{43}=)\.([az]*)$/.exec(header || '') || [];
  if (!key) return null;
  if (!shared.has(key)) {
    if (shared.size >= 5000) shared.delete(shared.keys().next().value);
    shared.set(key, nacl.box.before(Buffer.from(key, 'base64'), mine.secretKey));
  }
  return { secret: shared.get(key), unpacks: flags.includes('z'), automated: flags.includes('a') };
}

/** Server key (32 bytes), nonce (24), then the encrypted text; its first byte says whether it was packed. */
export async function seal(value, page) {
  const text = Buffer.from(JSON.stringify(value));
  const small = page.unpacks && text.length > 1000;
  const message = Buffer.concat([Buffer.from([small ? 1 : 0]), small ? await deflate(text) : text]);
  const nonce = nacl.randomBytes(nacl.box.nonceLength);
  return Buffer.concat([mine.publicKey, nonce, nacl.box.after(message, nonce, page.secret)]);
}
