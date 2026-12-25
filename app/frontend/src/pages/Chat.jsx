import 'katex/dist/katex.min.css';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAccount } from '../account.js';
import { getCatalog, useLoad } from '../api.js';
import { loadInfo, loadList, newChatId, openChat, send, stopChat, useChats, useOwner } from '../chats.js';
import ChatList, { DeleteDialog, Menu, openWindow, RenameBox } from '../components/ChatList.jsx';
import DraftCard from '../components/DraftCard.jsx';
import Layout from '../components/Layout.jsx';
import { GoogleButton } from '../components/SignIn.jsx';
import { Button, Icon, Waiting } from '../components/ui.jsx';
import { markdownHtml } from '../markdown.js';

const ABOUT_QUESTION = ['Explain this step by step', 'Give me only a hint', 'Which mistakes do people make here?', 'Make a test of similar questions'];
const ICON = 'w-9 h-9 rounded-lg inline-flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container';
const typed = new Map(); // unsent text per chat, kept while moving between chats

function Answer({ text }) {
  const navigate = useNavigate();
  const html = useMemo(() => ({ __html: markdownHtml(text) }), [text]);
  const onClick = (e) => {
    const a = e.target.closest('a[data-inside]');
    if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); navigate(a.getAttribute('href')); }
  };
  return <div className="answer" onClick={onClick} dangerouslySetInnerHTML={html} />;
}

function QuestionChip({ id, onRemove }) {
  const catalog = useLoad(getCatalog, 'catalog');
  const q = catalog.data?.find((x) => x.id === id);
  return (
    <span className="inline-flex items-center max-w-full rounded-lg bg-surface-container-high text-xs">
      <Link to={`/solve/${id}`} className="min-w-0 h-9 pl-2.5 pr-2.5 inline-flex items-center gap-1.5 hover:text-primary"><Icon name="quiz" className="text-primary" /><span className="truncate">{q ? `${q.topic} ${q.number}` : 'Question'}</span></Link>
      {onRemove && <button type="button" aria-label="Remove the question" onClick={onRemove} className="w-9 h-9 inline-flex items-center justify-center text-on-surface-variant hover:text-on-surface"><Icon name="close" /></button>}
    </span>
  );
}

function CopyButton({ text }) {
  const [done, setDone] = useState(false);
  if (!navigator.clipboard) return null; // browsers allow it only on localhost or https
  return <button type="button" aria-label={done ? 'Copied' : 'Copy'} title="Copy" onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })} className={ICON}><Icon name={done ? 'check_circle' : 'content_copy'} className={done ? 'text-primary' : ''} /></button>;
}

function Said({ message, busy, onEdit }) {
  const [text, setText] = useState(null);
  if (text !== null) {
    return (
      <form className="rounded-2xl bg-surface-container-high p-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onEdit(text.trim()); setText(null); } }}>
        <textarea autoFocus aria-label="Edit message" rows={3} maxLength={6000} value={text} onChange={(e) => setText(e.target.value)} className="w-full bg-transparent text-sm outline-none resize-y" />
        <p className="text-xs text-on-surface-variant mb-2">The conversation continues from here. Later messages are replaced.</p>
        <div className="flex justify-end gap-2"><Button variant="ghost" size="sm" className="min-h-10" onClick={() => setText(null)}>Cancel</Button><Button type="submit" size="sm" className="min-h-10" disabled={!text.trim()}>Send</Button></div>
      </form>
    );
  }
  return (
    <div className="group flex flex-col items-end" data-said>
      {message.question && <div className="mb-1 max-w-[85%]"><QuestionChip id={message.question} /></div>}
      <div className="max-w-[85%] rounded-2xl bg-surface-container-high px-4 py-2.5 text-[0.95rem] leading-relaxed whitespace-pre-wrap break-words">{message.text}</div>
      <div className="flex sm:opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
        <CopyButton text={message.text} />
        <button type="button" aria-label="Edit message" title="Edit" disabled={busy} onClick={() => setText(message.text)} className={ICON}><Icon name="edit" /></button>
      </div>
    </div>
  );
}

function Composer({ first, value, onChange, onSend, onStop, busy, blocked, question, onRemoveQuestion, box }) {
  useLayoutEffect(() => { const el = box.current; el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 200)}px`; }, [value, box]);
  const ready = value.trim() && !busy && !blocked;
  const onKeyDown = (e) => {
    // On a touch keyboard Enter makes a new line, as in other chat apps.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !window.matchMedia('(pointer: coarse)').matches) { e.preventDefault(); if (ready) onSend(value); }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ready) onSend(value); }} className="rounded-3xl bg-surface-container border border-outline-variant/40 focus-within:border-primary/60 p-2.5 shadow-lg">
      {question && <div className="px-1 pb-1"><QuestionChip id={question} onRemove={onRemoveQuestion} /></div>}
      <div className="flex items-end gap-2">
        <textarea ref={box} rows={1} aria-label="Message the tutor" maxLength={6000} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} placeholder={first ? "Ask a doubt, or describe the test you want" : "Message the tutor"} className="flex-1 min-w-0 bg-transparent px-2 py-2 text-[0.95rem] leading-6 outline-none focus-visible:outline-none resize-none placeholder-outline" />
        {busy
          ? <button type="button" aria-label="Stop" onClick={onStop} className="w-10 h-10 shrink-0 rounded-full bg-on-surface text-background inline-flex items-center justify-center"><Icon name="stop" className="text-xl" /></button>
          : <button type="submit" aria-label="Send" disabled={!ready} className="w-10 h-10 shrink-0 rounded-full bg-primary text-on-primary inline-flex items-center justify-center disabled:bg-surface-container-highest disabled:text-outline"><Icon name="arrow_upward" className="text-xl" /></button>}
      </div>
    </form>
  );
}

const Chip = ({ children, onClick }) => <button type="button" onClick={onClick} className="text-left text-sm px-3.5 py-2 min-h-10 rounded-2xl border border-outline-variant/40 text-on-surface-variant hover:text-on-surface hover:border-primary/50 hover:bg-surface-container">{children}</button>;

function Room({ id, isNew, user }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [params] = useSearchParams();
  const { open, info } = useChats();
  const chat = open[id];
  const slot = isNew ? 'new' : id;
  const [text, setTextNow] = useState(() => state?.ask || typed.get(slot) || '');
  const [question, setQuestion] = useState(() => (isNew && /^[\w.-]{1,120}$/.test(params.get('question') || '') ? params.get('question') : ''));
  const [away, setAway] = useState(false);
  const box = useRef(null);
  const scroller = useRef(null);
  const follow = useRef(true);
  const setText = (value) => { typed.set(slot, value); setTextNow(value); };

  useEffect(() => { if (!isNew) openChat(id); }, [id, isNew]);
  useEffect(() => {
    const again = () => { if (!isNew) openChat(id); };
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [id, isNew]);
  useEffect(() => { if (window.matchMedia('(pointer: fine)').matches) box.current?.focus(); }, []);
  const messages = chat?.messages || [];
  const { live, busy, failed } = chat || {};
  useLayoutEffect(() => { if (follow.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight; }, [messages, live, failed]);
  function onScroll() {
    const el = scroller.current;
    follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    setAway(!follow.current);
  }
  const toEnd = () => { follow.current = true; scroller.current.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }); };

  function ask(said, options = {}) {
    if (busy || out) return;
    follow.current = true;
    send(id, said, options);
    if (isNew) navigate(`/chat/${id}`, { replace: true });
  }
  function sendTyped(said) {
    ask(said.trim(), question ? { question } : {});
    setText(''); setQuestion('');
  }
  const out = info?.left === 0;
  const lastAsked = messages.findLast((m) => m.role === 'user');
  const again = () => ask(lastAsked.text, { replace: lastAsked.id, question: lastAsked.question });
  const last = messages.at(-1);
  const newestDraft = messages.findLast((m) => m.draft)?.draft.id;
  const composer = (
    <>
      <Composer first={isNew} box={box} value={text} onChange={setText} onSend={sendTyped} onStop={() => stopChat(id)} busy={busy} blocked={out} question={question} onRemoveQuestion={() => setQuestion('')} />
      <p className="text-center text-[11px] text-outline mt-2 px-2">{out ? 'You have used all of today\'s messages. More tomorrow.' : info?.left <= 15 ? `${info.left} message${info.left === 1 ? '' : 's'} left today.` : 'The tutor can make mistakes. Check important answers against the official key.'}</p>
    </>
  );

  if (isNew && !messages.length) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="min-h-full max-w-3xl mx-auto w-full px-4 py-6 flex flex-col justify-center" data-new-chat>
          <div className="flex items-center justify-center gap-3 mb-6">
            <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-primary to-primary-container text-on-primary flex items-center justify-center"><Icon name="psychology" className="text-2xl" /></span>
            <h1 className="text-2xl sm:text-3xl font-bold font-headline">What shall we work on{user.name ? `, ${user.name.split(' ')[0]}` : ''}?</h1>
          </div>
          {composer}
          <div className="mt-5">
            {question
              ? <div className="flex flex-wrap gap-2 justify-center" data-ideas>{ABOUT_QUESTION.map((t) => <Chip key={t} onClick={() => sendTyped(t)}>{t}</Chip>)}</div>
              : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" data-ideas>
                  {(info?.ideas || []).map((i) => (
                    <button key={i.title} type="button" onClick={() => { setText(i.text); box.current?.focus(); }} className="text-left p-3.5 rounded-2xl border border-outline-variant/30 hover:border-primary/50 hover:bg-surface-container flex gap-3">
                      <Icon name={i.icon} className="text-xl text-primary mt-0.5" />
                      <span className="min-w-0"><span className="block text-sm font-medium">{i.title}</span><span className="block text-xs text-on-surface-variant mt-0.5 line-clamp-2">{i.text}</span></span>
                    </button>
                  ))}
                </div>
              )}
          </div>
        </div>
      </div>
    );
  }
  if (!chat?.loaded) return <div className="flex-1">{chat?.error?.status === 404 ? <p className="p-6 text-sm text-on-surface-variant">This chat does not exist any more. <Link to="/chat" className="text-primary underline">Start a new one</Link></p> : <Waiting error={chat?.error} retry={() => openChat(id)} />}</div>;
  return (
    <>
      <div className="flex-1 min-h-0 relative">
        <div ref={scroller} onScroll={onScroll} className="h-full overflow-y-auto">
          <div role="log" aria-label="Conversation" className="max-w-3xl mx-auto w-full px-4 py-6 space-y-5">
            {messages.map((m) => (m.role === 'user'
              ? <Said key={m.id} message={m} busy={busy} onEdit={(t) => ask(t, { replace: m.id, question: m.question })} />
              : (
                <div key={m.id} data-reply>
                  {m.text && <Answer text={m.text} />}
                  {m.draft && <DraftCard key={m.draft.id} chat={id} draft={m.draft} older={m.draft.id !== newestDraft} />}
                  {m.stopped && !failed && <p className="text-xs text-outline mt-2">Stopped</p>}
                  <div className="flex -ml-2 mt-1">
                    {m.text && <CopyButton text={m.text} />}
                    {m === last && !busy && lastAsked && <button type="button" aria-label="Answer again" title="Answer again" onClick={again} className={ICON}><Icon name="replay" /></button>}
                  </div>
                  {m === last && !busy && m.suggestions?.length > 0 && <div className="flex flex-wrap gap-2 mt-2" data-suggestions>{m.suggestions.map((s) => <Chip key={s} onClick={() => ask(s)}>{s}</Chip>)}</div>}
                </div>
              )))}
            {live && (
              <div data-live>
                {live.text && <Answer text={live.text} />}
                {live.draft && <p className="my-3 p-4 rounded-2xl border border-outline-variant/30 bg-surface-container text-sm">{live.draft.name}</p>}
                {(!live.text || live.status) && <p role="status" className="flex items-center gap-2 text-sm text-on-surface-variant mt-2"><span className="w-2.5 h-2.5 rounded-full bg-primary breathe" />{live.status || 'Thinking'}</p>}
              </div>
            )}
            {failed && <div role="alert" className="rounded-xl border border-tertiary/40 bg-tertiary-container/10 p-3 flex flex-wrap items-center gap-3 text-sm"><Icon name="error" className="text-xl text-tertiary" /><span className="flex-1 min-w-[12rem]">{failed}</span><Button variant="secondary" size="sm" className="min-h-10" onClick={again}><Icon name="replay" />Try again</Button></div>}
          </div>
        </div>
        {away && <button type="button" aria-label="Go to the latest message" onClick={toEnd} className="absolute bottom-3 left-1/2 -translate-x-1/2 w-10 h-10 rounded-full bg-surface-container-highest border border-outline-variant/40 shadow-lg inline-flex items-center justify-center"><Icon name="expand_more" className="text-2xl" /></button>}
      </div>
      <div className="max-w-3xl mx-auto w-full px-3 sm:px-4 pb-2">{composer}</div>
    </>
  );
}

function Tutor({ user }) {
  const { id } = useParams();
  const { key } = useLocation();
  const navigate = useNavigate();
  const { info, infoError, list } = useChats();
  const fresh = useMemo(newChatId, [key]);
  const [drawer, setDrawer] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const closeDialog = useCallback(() => setDeleting(false), []);
  const closeDrawer = useCallback(() => setDrawer(false), []);
  const chat = id && list?.find((c) => c.id === id);
  useEffect(() => {
    loadInfo(); loadList();
    window.addEventListener('focus', loadList);
    return () => window.removeEventListener('focus', loadList);
  }, [user.id]);
  useEffect(() => { if (!id) loadInfo(); setRenaming(false); }, [id]);
  useEffect(() => { document.title = `${chat?.title || 'Tutor'} | AimGate`; }, [chat?.title]);
  useEffect(() => {
    if (!drawer) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setDrawer(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer]);
  if (!info) return <Waiting error={infoError} retry={loadInfo} />;
  if (!info.enabled) return <div className="max-w-md mx-auto p-8 text-center"><Icon name="psychology" className="text-5xl text-primary mx-auto" /><h1 className="text-xl font-bold font-headline mt-3">The tutor is not set up yet</h1><p className="text-sm text-on-surface-variant mt-2">Add a Gemini API key as GEMINI_API_KEY in backend/.env and restart the server.</p></div>;
  return (
    <div className="h-full flex">
      <aside className="hidden lg:block w-72 shrink-0 border-r border-outline-variant/20 bg-surface-container-low"><ChatList current={id} /></aside>
      {drawer && <div className="lg:hidden fixed inset-0 z-50 bg-black/50" onClick={closeDrawer}><div role="dialog" aria-modal="true" aria-label="Chats" onClick={(e) => e.stopPropagation()} className="h-full w-[85vw] max-w-xs bg-surface-container-low border-r border-outline-variant/30"><ChatList current={id} onPick={closeDrawer} /></div></div>}
      <div className="flex-1 min-w-0 flex flex-col">
        <div className={`h-12 px-2 sm:px-4 items-center gap-1 ${chat ? 'flex' : 'flex lg:hidden'}`}>
          <button type="button" aria-label="All chats" onClick={() => setDrawer(true)} className={`${ICON} lg:hidden !w-10 !h-10`}><Icon name="menu" className="text-xl" /></button>
          {chat && renaming ? <RenameBox chat={chat} onDone={() => setRenaming(false)} /> : <button type="button" disabled={!chat} title="Rename" onClick={() => setRenaming(true)} className="min-w-0 truncate text-sm font-medium px-2 h-9 rounded-lg enabled:hover:bg-surface-container" data-chat-title>{chat?.title || 'New chat'}</button>}
          {chat && !renaming && <Menu label="Chat options" items={[
            { icon: 'edit', label: 'Rename', run: () => setRenaming(true) },
            { icon: 'open_in_new', label: 'Open in new window', run: () => openWindow(chat.id) },
            { icon: 'delete', label: 'Delete', danger: true, run: () => setDeleting(true) },
          ]} />}
          <Link to="/chat" aria-label="New chat" className={`${ICON} lg:hidden !w-10 !h-10 ml-auto`}><Icon name="add" className="text-2xl" /></Link>
        </div>
        <Room key={id || fresh} id={id || fresh} isNew={!id} user={user} />
      </div>
      {deleting && chat && <DeleteDialog chat={chat} onClose={closeDialog} onDeleted={() => navigate('/chat', { replace: true })} />}
    </div>
  );
}

export default function Chat() {
  const { ready, signedIn, user, googleClientId } = useAccount();
  useOwner(signedIn ? user?.id : null);
  return (
    <Layout title="Tutor" fill>
      {signedIn && user ? <Tutor user={user} /> : !ready ? <Waiting /> : (
        <div className="h-full overflow-y-auto"><div className="max-w-md mx-auto px-6 py-12 text-center">
          <span className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-primary to-primary-container text-on-primary flex items-center justify-center"><Icon name="psychology" className="text-3xl" /></span>
          <h1 className="text-2xl font-bold font-headline mt-4">Your GATE tutor</h1>
          <p className="text-sm text-on-surface-variant mt-2 mb-6">Ask any doubt, go through your mistakes, and get tests made from past-year questions on exactly what you find hard. Sign in so it knows your progress.</p>
          {googleClientId ? <div className="flex justify-center"><GoogleButton /></div> : <p className="text-sm text-secondary">Google sign-in is not set up on this server.</p>}
        </div></div>
      )}
    </Layout>
  );
}
