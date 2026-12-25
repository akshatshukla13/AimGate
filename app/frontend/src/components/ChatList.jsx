import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { deleteChat, renameChat, useChats } from '../chats.js';
import { Button, buttonClass, Icon, Modal } from './ui.jsx';

const DAY = 864e5;
function group(at) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const t = new Date(at).getTime();
  return t >= today ? 'Today' : t >= today - DAY ? 'Yesterday' : t >= today - 7 * DAY ? 'Last 7 days' : t >= today - 30 * DAY ? 'Last 30 days' : 'Older';
}
export const openWindow = (id) => window.open(`/chat/${id}`, `chat-${id}`, window.matchMedia('(min-width: 640px)').matches ? 'popup,width=1000,height=820' : undefined);

/** Three-dot menu. It sits above everything, so a scrolling list cannot cut it off. */
export function Menu({ label, items, className = '' }) {
  const [at, setAt] = useState(null);
  const button = useRef(null);
  useEffect(() => {
    if (!at) return undefined;
    const close = () => setAt(null);
    const onKey = (e) => { if (e.key === 'Escape') { close(); button.current?.focus(); } };
    window.addEventListener('click', close); window.addEventListener('keydown', onKey); window.addEventListener('resize', close); document.addEventListener('scroll', close, true);
    return () => { window.removeEventListener('click', close); window.removeEventListener('keydown', onKey); window.removeEventListener('resize', close); document.removeEventListener('scroll', close, true); };
  }, [at]);
  function toggle(e) {
    e.preventDefault(); e.stopPropagation();
    const r = button.current.getBoundingClientRect();
    const height = items.length * 44 + 8;
    setAt(at ? null : { left: Math.max(8, Math.min(r.left, window.innerWidth - 208)), top: r.bottom + height > window.innerHeight ? r.top - height : r.bottom });
  }
  return (
    <>
      <button ref={button} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={Boolean(at)} onClick={toggle} className={`w-9 h-9 shrink-0 rounded-lg inline-flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest ${className} ${at ? '!opacity-100' : ''}`}><Icon name="more_vert" className="text-lg" /></button>
      {at && (
        <div role="menu" style={at} className="fixed z-[60] w-[200px] py-1 rounded-xl bg-surface-container-highest border border-outline-variant/40 shadow-xl">
          {items.map((i) => <button key={i.label} role="menuitem" type="button" onClick={() => { setAt(null); i.run(); }} className={`w-full h-11 px-3 flex items-center gap-3 text-sm text-left hover:bg-surface-bright ${i.danger ? 'text-tertiary' : ''}`}><Icon name={i.icon} className="text-lg" />{i.label}</button>)}
        </div>
      )}
    </>
  );
}

export function RenameBox({ chat, onDone }) {
  const [title, setTitle] = useState(chat.title);
  const [error, setError] = useState('');
  const done = useRef(false);
  async function save() {
    if (done.current) return;
    const name = title.trim();
    if (!name || name === chat.title) { done.current = true; onDone(); return; }
    done.current = true;
    try { await renameChat(chat.id, name); onDone(); } catch (e) { done.current = false; setError(e.message); }
  }
  return (
    <form className="flex-1 min-w-0" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <input autoFocus aria-label="Chat name" value={title} maxLength={80} onFocus={(e) => e.target.select()} onChange={(e) => setTitle(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); done.current = true; onDone(); } }} className="w-full h-9 px-2 rounded-lg bg-surface-container-lowest border border-primary/50 text-sm" />
      {error && <p role="alert" className="text-xs text-tertiary">{error}</p>}
    </form>
  );
}
export function DeleteDialog({ chat, onClose, onDeleted }) {
  const [error, setError] = useState('');
  async function go() { try { await deleteChat(chat.id); onDeleted(); onClose(); } catch (e) { setError(e.message); } }
  return (
    <Modal title="Delete this chat?" onClose={onClose}>
      <p className="text-sm text-on-surface-variant mb-4">“{chat.title}” will be deleted for good. Tests you published from it stay in Tests.</p>
      {error && <p role="alert" className="text-sm text-tertiary mb-3">{error}</p>}
      <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={go}>Delete</Button></div>
    </Modal>
  );
}

export default function ChatList({ current, onPick }) {
  const { list, listError, open } = useChats();
  const navigate = useNavigate();
  const [find, setFind] = useState('');
  const [renaming, setRenaming] = useState('');
  const [deleting, setDeleting] = useState(null);
  const closeDialog = useCallback(() => setDeleting(null), []);
  const shown = (list || []).filter((c) => c.title.toLowerCase().includes(find.trim().toLowerCase()));
  let last = '';
  return (
    <div className="h-full flex flex-col">
      <div className="p-3 space-y-2">
        <Link to="/chat" onClick={onPick} className={buttonClass('secondary', 'md', 'w-full min-h-11')}><Icon name="add" className="text-lg" />New chat</Link>
        {list?.length > 5 && <label className="flex items-center gap-2 h-10 px-3 rounded-lg bg-surface-container-lowest border border-outline-variant/20"><Icon name="search" className="text-on-surface-variant" /><input aria-label="Search chats" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search chats" className="flex-1 min-w-0 bg-transparent text-sm outline-none placeholder-outline" /></label>}
      </div>
      <nav aria-label="Chats" className="flex-1 min-h-0 overflow-y-auto px-2 pb-3">
        {listError && !list && <p className="p-3 text-sm text-tertiary">{listError.message}</p>}
        {list && !shown.length && <p className="p-3 text-sm text-on-surface-variant">{find ? 'No chat with this name.' : 'Your chats appear here.'}</p>}
        {shown.map((c) => {
          const g = group(c.updatedAt);
          const heading = g !== last && <p className="px-2 pt-3 pb-1 text-xs font-medium text-outline">{g}</p>;
          last = g;
          const active = c.id === current;
          return (
            <div key={c.id}>
              {heading}
              <div data-chat={c.id} className={`group flex items-center rounded-lg ${active ? 'bg-surface-container-high' : 'hover:bg-surface-container'}`}>
                {renaming === c.id ? <RenameBox chat={c} onDone={() => setRenaming('')} /> : (
                  <>
                    <Link to={`/chat/${c.id}`} onClick={onPick} onDoubleClick={() => setRenaming(c.id)} aria-current={active ? 'page' : undefined} title={c.title} className={`flex-1 min-w-0 h-11 sm:h-10 px-2 flex items-center gap-2 text-sm ${active ? 'text-on-surface' : 'text-on-surface-variant'}`}>
                      <span className="truncate">{c.title}</span>{open[c.id]?.busy && <span aria-label="Answering" className="w-2 h-2 shrink-0 rounded-full bg-primary breathe" />}
                    </Link>
                    <Menu label={`Options for ${c.title}`} className="sm:opacity-0 group-hover:opacity-100 focus:opacity-100" items={[
                      { icon: 'edit', label: 'Rename', run: () => setRenaming(c.id) },
                      { icon: 'open_in_new', label: 'Open in new window', run: () => openWindow(c.id) },
                      { icon: 'delete', label: 'Delete', danger: true, run: () => setDeleting(c) },
                    ]} />
                  </>
                )}
              </div>
            </div>
          );
        })}
      </nav>
      {deleting && <DeleteDialog chat={deleting} onClose={closeDialog} onDeleted={() => { if (deleting.id === current) navigate('/chat', { replace: true }); }} />}
    </div>
  );
}
