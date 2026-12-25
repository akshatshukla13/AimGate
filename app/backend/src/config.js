import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });

export const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
export const MONGODB_DB = process.env.MONGODB_DB || 'gate_overflow_2027';
export const PORT = Number(process.env.PORT) || 5050;
export const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
export const GEMINI_API_KEY = process.env.GEMINI_API_KEY || process.env.GEMINIAPIKEY || '';
// Tried in this order when one is busy. The last, a small quick one, also names chats and suggests messages.
export const GEMINI_MODELS = (process.env.GEMINI_MODELS || 'gemini-3.8-flash,gemini-3.5-flash,gemini-3.5-flash-lite').split(',').map((m) => m.trim()).filter(Boolean);
export const TUTOR_DAILY_LIMIT = Number(process.env.TUTOR_DAILY_LIMIT) || 100; // messages per student
const number = (name, other) => (process.env[name]?.trim() && Number(process.env[name]) >= 0 ? Number(process.env[name]) : other);
// Different questions one reader may open per day, and see the first lines of in lists.
export const LIMITS = {
  user: { seen: number('USER_DAILY_QUESTIONS', 300), listed: number('USER_DAILY_LISTED', 1500) },
  guest: { seen: number('GUEST_DAILY_QUESTIONS', 20), listed: number('GUEST_DAILY_LISTED', 150) },
};
export const TURNSTILE = { siteKey: process.env.TURNSTILE_SITE_KEY?.trim() || '', secret: process.env.TURNSTILE_SECRET_KEY?.trim() || '' };
/** Lets readers compare a question with its picture from the PDF. Off: the server hides those pictures too. */
export const COMPARE_PDF = process.env.COMPARE_PDF === '1';
export const IMAGE_CACHE_MB = number('IMAGE_CACHE_MB', 64);
export const TRUST_PROXY = number('TRUST_PROXY', 0); // how many proxies (host, CDN) stand in front of this server
