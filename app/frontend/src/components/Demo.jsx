import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAccount } from '../account.js';
import { Icon, Modal } from './ui.jsx';

/** Offers a short recorded tour to visitors who have not signed in. */
export default function Demo() {
  const { user, ready } = useAccount();
  const [, setParams] = useSearchParams();
  if (!ready || user) return null;
  return (
    <button type="button" data-demo onClick={() => setParams({ demo: '1' }, { replace: true })} className="w-full mb-6 p-3 flex items-center gap-4 text-left bg-surface-container rounded-xl border border-primary/30 hover:border-primary/60 transition-colors">
      <span className="relative shrink-0 w-32 sm:w-44 aspect-video rounded-lg overflow-hidden bg-surface-container-high">
        <img src="/demo.jpg" alt="" className="w-full h-full object-cover" />
        <span className="absolute inset-0 flex items-center justify-center bg-black/30"><Icon name="play_circle" className="text-4xl text-primary" /></span>
      </span>
      <span className="min-w-0">
        <span className="block font-semibold font-headline">Watch the demo</span>
        <span className="block text-sm text-on-surface-variant mt-0.5">See practice, the AI tutor and timed tests in under a minute and a half. No sign-in needed.</span>
      </span>
    </button>
  );
}

/** The tour itself. /dashboard?demo opens it directly, for links from elsewhere, without waiting for the questions to load. */
export function DemoPlayer() {
  const [params, setParams] = useSearchParams();
  const close = useCallback(() => setParams({}, { replace: true }), [setParams]);
  if (!params.has('demo')) return null;
  return (
    <Modal title="AimGate demo" wide onClose={close}>
      <video src="/demo.mp4" poster="/demo.jpg" controls autoPlay playsInline className="w-full aspect-video rounded-lg bg-black" />
    </Modal>
  );
}
