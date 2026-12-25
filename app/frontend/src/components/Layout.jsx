import { useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAccount } from '../account.js';
import { Avatar } from '../pages/Account.jsx';
import { buttonClass, Icon, Logo } from './ui.jsx';

const NAV = [
  { icon: 'dashboard', label: 'Dashboard', to: '/dashboard' },
  { icon: 'menu_book', label: 'Problems', to: '/problems' },
  { icon: 'category', label: 'Practice', to: '/practice' },
  { icon: 'chat', label: 'Tutor', to: '/chat' },
  { icon: 'assignment', label: 'Tests', to: '/tests' },
  { icon: 'bar_chart', label: 'Progress', to: '/progress' },
  { icon: 'bookmark', label: 'Bookmarked', to: '/problems?bookmarked=1', wide: true }, // phones: in the filters
];

function useNav() {
  const { pathname, search } = useLocation();
  const bookmarked = pathname === '/problems' && new URLSearchParams(search).has('bookmarked');
  return NAV.map((item) => ({ ...item, active: item.to.includes('?') ? bookmarked : (pathname === item.to || (['/tests', '/chat'].includes(item.to) && pathname.startsWith(`${item.to}/`))) && !bookmarked }));
}

/** Phones: a labelled bar within reach of the thumb. */
function BottomBar() {
  return (
    <nav aria-label="Main" className="sm:hidden fixed inset-x-0 bottom-0 z-40 bg-surface-container-lowest border-t border-outline-variant/30 grid grid-cols-6 pb-[env(safe-area-inset-bottom)]">
      {useNav().filter((n) => !n.wide).map(({ icon, label, to, active }) => (
        <Link key={to} to={to} aria-current={active ? 'page' : undefined} className={`h-14 flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${active ? 'text-primary' : 'text-on-surface-variant'}`}>
          <span className={`px-3 py-0.5 rounded-full ${active ? 'bg-primary-container/20' : ''}`}><Icon name={icon} className="text-xl" /></span>
          {label}
        </Link>
      ))}
    </nav>
  );
}

function Sidebar() {
  const items = useNav();
  return (
    <aside className="hidden sm:flex fixed left-0 top-0 h-full w-20 bg-surface-container-lowest border-r border-outline-variant/30 flex-col items-center py-4 z-40">
      <Link to="/dashboard" aria-label="AimGate home" className="mb-8 rounded-xl glow-primary">
        <Logo className="w-10 h-10 rounded-xl flex" />
      </Link>
      <nav className="flex flex-col items-center gap-2">
        {items.map(({ icon, label, to, active }) => (
            <Link
              key={to}
              to={to}
              aria-label={label}
              aria-current={active ? 'page' : undefined}
              className={`w-12 h-12 rounded-xl flex items-center justify-center transition-all duration-200 group relative ${active ? 'bg-primary-container/20 text-primary' : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'}`}
            >
              <Icon name={icon} className="text-2xl" />
              <span className="absolute left-14 bg-surface-container-highest text-on-surface text-xs font-medium px-2 py-1 rounded whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50">{label}</span>
              {active && <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-6 bg-primary rounded-r-full" />}
            </Link>
        ))}
      </nav>
    </aside>
  );
}

/** `fill`: the page takes exactly the space under the header and scrolls inside, like the chat. */
export default function Layout({ title, fill, children }) {
  const navigate = useNavigate();
  const { user, signedIn, ready } = useAccount();
  const openSearch = () => {
    const box = document.getElementById('question-search');
    if (box) box.focus();
    else navigate('/problems', { state: { focus: true } });
  };

  useEffect(() => {
    document.title = `${title} | AimGate`;
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="min-h-screen bg-background">
      <Sidebar />
      <BottomBar />
      <div className="sm:ml-20 flex flex-col min-h-screen pb-[var(--bottom-bar)]">
        <header className="h-14 bg-background/80 backdrop-blur-xl border-b border-outline-variant/30 flex items-center px-4 sm:px-6 gap-2 sm:gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-2 flex-1 text-sm">
            <Link to="/dashboard" aria-label="AimGate home" className="sm:hidden shrink-0 rounded-lg"><Logo className="w-8 h-8 rounded-lg flex" /></Link>
            <Link to="/dashboard" className="hidden sm:inline font-semibold font-headline text-on-surface-variant hover:text-on-surface transition-colors">AimGate</Link>
            <Icon name="chevron_right" className="hidden sm:inline text-base text-outline" />
            <span className="font-medium text-base sm:text-sm">{title}</span>
          </div>
          <button type="button" onClick={openSearch} aria-label="Search questions" className="min-w-10 min-h-10 sm:min-h-0 justify-center flex items-center gap-2 bg-surface-container px-3 py-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-all">
            <Icon name="search" />
            <span className="hidden sm:inline text-xs">Search...</span>
            <span className="hidden sm:inline text-xs text-outline border border-outline/30 rounded px-1">Ctrl K</span>
          </button>
          {user
            ? <Link to="/account" aria-label={`Account of ${user.name}`} title={user.email} className="shrink-0 rounded-full relative"><Avatar user={user} />{!signedIn && ready && <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-tertiary-container border-2 border-background" />}</Link>
            : <Link to="/account" className={buttonClass('secondary', 'sm', 'min-h-10 sm:min-h-0 whitespace-nowrap')}><Icon name="person" />Sign in</Link>}
        </header>
        <main className={fill ? 'h-[calc(100dvh-3.5rem-var(--bottom-bar))] min-w-0' : 'flex-1 min-w-0'}>{children}</main>
      </div>
    </div>
  );
}
