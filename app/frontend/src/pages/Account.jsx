import { useState } from 'react';
import { deleteAccount, signOut, sync, useAccount } from '../account.js';
import Layout from '../components/Layout.jsx';
import { GoogleButton } from '../components/SignIn.jsx';
import { Button, Card, Icon, Modal } from '../components/ui.jsx';
import { saveSetting, useProgress } from '../progress.js';

export const DEFAULT_GOAL = 20;
const FIELD = 'mt-1 w-full bg-surface-container-lowest text-sm rounded-lg px-3 py-2 border border-outline-variant/30';
const SYNC = { busy: 'Saving...', done: 'Everything is saved to your account', offline: 'Not connected. Your work is safe on this device and will be saved later', idle: '' };

export default function Account() {
  const { user, signedIn, ready, googleClientId, sync: status } = useAccount();
  const { settings, pending } = useProgress();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (job) => { setBusy(true); setError(''); try { await job(); setAsking(false); } catch (e) { setError(e.message); } setBusy(false); };
  return (
    <Layout title="Account">
      <div className="p-4 sm:p-6 max-w-2xl mx-auto space-y-6">
        <Card className="p-5">
          {user && signedIn ? (
            <>
              <div className="flex items-center gap-4">
                <Avatar user={user} size="w-14 h-14 text-xl" />
                <div className="min-w-0"><h1 className="font-semibold font-headline truncate">{user.name}</h1><p className="text-sm text-on-surface-variant truncate">{user.email}</p></div>
              </div>
              <p role="status" className="flex items-center gap-2 text-xs text-on-surface-variant mt-4"><Icon name={status === 'offline' ? 'cloud_off' : 'cloud_done'} className="text-base" />{SYNC[status]}{status === 'offline' && <button type="button" className="text-primary underline" onClick={sync}>Try now</button>}</p>
              <div className="flex flex-wrap gap-2 mt-4">
                <Button variant="secondary" className="min-h-11" disabled={busy} onClick={() => run(signOut)}><Icon name="logout" />Sign out</Button>
                <Button variant="ghost" className="min-h-11 !text-tertiary" disabled={busy} onClick={() => setAsking(true)}>Delete account</Button>
              </div>
            </>
          ) : (
            <>
              <h1 className="font-semibold font-headline mb-1">{user ? 'Sign in again' : 'Sign in to keep your progress'}</h1>
              <p className="text-sm text-on-surface-variant mb-4">{user ? `Your sign-in as ${user.email} has ended. ${pending ? 'Recent work is on this device and will be saved once you sign in.' : 'Sign in to keep saving.'}` : 'Your answers, tests, bookmarks and notes are saved in this browser only. Sign in to see them on all your devices. What you did so far comes along.'}</p>
              {googleClientId ? <GoogleButton /> : <p className="text-sm text-secondary flex gap-2"><Icon name="error" className="mt-0.5" />{ready ? 'Google sign-in is not set up on this server yet. The steps are in app/README.md.' : 'Connecting to the server...'}</p>}
            </>
          )}
          {error && <p role="alert" className="text-sm text-tertiary mt-3">{error}</p>}
        </Card>
        <Card className="p-5">
          <h2 className="font-semibold font-headline mb-4">Study plan</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="text-xs text-on-surface-variant">Questions per day
              <input key={`goal${settings.goal}`} type="number" min="1" max="500" defaultValue={settings.goal || DEFAULT_GOAL} onBlur={(e) => { const n = Math.min(500, Math.max(1, Math.round(Number(e.target.value)) || DEFAULT_GOAL)); if (n !== settings.goal) saveSetting('goal', n); }} className={FIELD} />
            </label>
            <label className="text-xs text-on-surface-variant">Your exam date
              <input key={`exam${settings.examDate}`} type="date" defaultValue={settings.examDate || ''} onBlur={(e) => { if (e.target.value !== (settings.examDate || '')) saveSetting('examDate', e.target.value); }} className={FIELD} />
            </label>
          </div>
          <p className="text-xs text-on-surface-variant mt-3">Both show on the dashboard. Take the exam date from the official GATE website.</p>
        </Card>
      </div>
      {asking && (
        <Modal title="Delete your account?" onClose={() => setAsking(false)}>
          <p className="text-sm text-on-surface-variant mb-4">This removes your answers, tests, bookmarks and notes from the server and from this device. It cannot be undone.</p>
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setAsking(false)}>Keep it</Button><Button variant="secondary" className="!text-tertiary" disabled={busy} onClick={() => run(deleteAccount)}>Delete everything</Button></div>
        </Modal>
      )}
    </Layout>
  );
}

export function Avatar({ user, size = 'w-8 h-8 text-sm' }) {
  const [broken, setBroken] = useState(false);
  return user.picture && !broken
    ? <img src={user.picture} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={`${size} rounded-full object-cover`} />
    : <span className={`${size} rounded-full bg-primary-container/30 text-primary font-bold inline-flex items-center justify-center`}>{user.name.slice(0, 1).toUpperCase()}</span>;
}
