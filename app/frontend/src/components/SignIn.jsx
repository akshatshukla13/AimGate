import { useEffect, useRef, useState } from 'react';
import { loadGoogle, signIn, useAccount } from '../account.js';

/** Google's own button. Google does not allow restyling it. */
export function GoogleButton() {
  const { googleClientId } = useAccount();
  const box = useRef(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!googleClientId) return undefined;
    let current = true;
    loadGoogle().then(() => {
      if (!current) return;
      const { id } = window.google.accounts;
      id.initialize({ client_id: googleClientId, callback: ({ credential }) => { setError(''); signIn(credential).catch((e) => current && setError(e.message)); } });
      id.renderButton(box.current, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with' });
    }).catch((e) => current && setError(e.message));
    return () => { current = false; };
  }, [googleClientId]);
  return (
    <div>
      <div ref={box} data-google className="min-h-[44px]" />
      {error && <p role="alert" className="text-sm text-tertiary mt-2">{error}</p>}
    </div>
  );
}
