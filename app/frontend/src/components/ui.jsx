import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import icons from '../icons.js';

export function Icon({ name, className = 'text-base' }) {
  return (
    <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor" aria-hidden="true" className={`shrink-0 ${className}`}>
      <path d={icons[name]} />
    </svg>
  );
}

const BADGES = {
  default: 'bg-surface-container-high text-on-surface-variant',
  primary: 'bg-primary-container/20 text-primary',
  medium: 'bg-secondary-container/20 text-secondary',
  hard: 'bg-tertiary-container/20 text-tertiary',
};
/** The AimGate mark: an A whose crossbar is an arrow. Same drawing as public/favicon.svg. */
export const Logo = ({ className = 'w-10 h-10 rounded-xl' }) => (
  <span className={`${className} shrink-0 bg-gradient-to-br from-primary to-primary-container text-on-primary inline-flex items-center justify-center`}>
    <svg viewBox="0 0 24 24" aria-hidden="true" className="w-full h-full" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M4 19.5 10.5 5 17 19.5M7 15h4.5L20 6.5M15.4 6.2h4.9v4.9" /></svg>
  </span>
);

export const Badge = ({ children, variant = 'default' }) => (
  <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${BADGES[variant]}`}>{children}</span>
);

const SIZES = { sm: 'px-3 py-1.5 text-sm rounded', md: 'px-4 py-2 text-sm rounded-lg' };
const VARIANTS = {
  primary: 'bg-gradient-to-br from-primary to-primary-container text-on-primary hover:opacity-90 glow-primary',
  secondary: 'bg-surface-container text-on-surface hover:bg-surface-container-high border border-outline-variant/30',
  ghost: 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container',
};
/** Button look, also for links: <Link className={buttonClass('primary')}>. */
export const buttonClass = (variant = 'primary', size = 'md', extra = '') => 'inline-flex items-center gap-2 font-medium transition-all duration-200 '
  + `disabled:opacity-50 disabled:cursor-not-allowed ${SIZES[size]} ${VARIANTS[variant]} ${extra}`;
export const Button = ({ variant, size, className, ...props }) => (
  <button type="button" className={buttonClass(variant, size, className)} {...props} />
);

export const Card = ({ children, className = '' }) => (
  <div className={`bg-surface-container rounded-xl border border-outline-variant/20 ${className}`}>{children}</div>
);

export const Spinner = () => (
  <div role="status" aria-label="Loading" className="w-8 h-8 border-2 border-outline-variant border-t-primary rounded-full animate-spin" />
);

/** Spinner or error message for a useLoad result that has no data yet. */
export function Waiting({ error, retry }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 min-h-[10rem] p-6">
      {error ? (
        <>
          <Icon name={error.signIn ? 'person' : 'error'} className={`text-4xl ${error.signIn ? 'text-primary' : 'text-tertiary'}`} />
          <p className="text-sm text-on-surface-variant text-center max-w-sm">{error.message}</p>
          <div className="flex gap-2">{error.signIn && <Link to="/account" className={buttonClass('primary', 'sm', 'min-h-10')}>Sign in</Link>}<Button variant="secondary" size="sm" className="min-h-10" onClick={retry}>Try again</Button></div>
        </>
      ) : <Spinner />}
    </div>
  );
}

/** Centred dialog; with `sheet` it slides up from the bottom edge on small screens. `wide` is for video. */
export function Modal({ title, onClose, sheet, wide, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className={`fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex justify-center ${sheet ? 'items-end sm:items-center sm:p-4' : 'items-center p-4'}`} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} className={`w-full ${wide ? 'max-w-5xl' : 'max-w-lg'} overflow-auto bg-surface-container border border-outline-variant/20 p-5 ${sheet ? 'max-h-[85dvh] rounded-t-2xl sm:rounded-2xl' : 'max-h-full rounded-2xl'}`}>
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-lg font-bold font-headline">{title}</h3>
          <button type="button" aria-label="Close" onClick={onClose} className="w-10 h-10 -mr-2 rounded-lg inline-flex items-center justify-center text-on-surface-variant hover:text-on-surface"><Icon name="close" className="text-xl" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
