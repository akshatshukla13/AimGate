// Opens what backend/src/seal.js encrypted. The key pair is made fresh for each page load and stays in memory.
import nacl from 'tweetnacl';

const mine = nacl.box.keyPair();
let server = null; // { key, secret } of the last answer
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Sent with each request: our public key, and what this browser is. */
export const pageHeader = () => `${btoa(String.fromCharCode(...mine.publicKey))}.${typeof DecompressionStream === 'undefined' ? '' : 'z'}${globalThis.navigator?.webdriver ? 'a' : ''}`;

export async function unseal(buffer) {
  const bytes = new Uint8Array(buffer);
  const key = bytes.slice(0, 32);
  if (!server || !same(server.key, key)) server = { key, secret: nacl.box.before(key, mine.secretKey) };
  const message = nacl.box.open.after(bytes.slice(56), bytes.slice(32, 56), server.secret);
  if (!message) throw new Error('The answer from the server could not be read. Please reload the page.');
  const body = message.slice(1);
  const text = message[0] ? await new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : new TextDecoder().decode(body);
  return JSON.parse(text);
}
