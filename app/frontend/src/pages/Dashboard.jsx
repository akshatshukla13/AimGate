import { Link } from 'react-router-dom';
import { getSubjects, useLoad } from '../api.js';
import Demo, { DemoPlayer } from '../components/Demo.jsx';
import Layout from '../components/Layout.jsx';
import { buttonClass, Card, Icon, Waiting } from '../components/ui.jsx';
import { useAccount } from '../account.js';
import { useProgress } from '../progress.js';
import { daysUntil, dueIds } from '../records.js';
import { dayKey, streak } from '../streak.js';
import { DEFAULT_GOAL } from './Account.jsx';

/** What to do today: goal, exam date, revision, and where they stopped. */
function Today() {
  const { user, ready } = useAccount();
  const { attempts, perDay, settings, lastOpened, log } = useProgress();
  const goal = settings.goal || DEFAULT_GOAL;
  const done = perDay[dayKey(new Date())]?.done || 0;
  const due = dueIds(attempts).length;
  const left = daysUntil(settings.examDate);
  const card = 'flex items-center gap-3 p-4 bg-surface-container rounded-xl border border-outline-variant/20 hover:border-primary/40 transition-colors min-w-0';
  return (
    <div className="mb-6 space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Link to="/account" className={`${card} flex-col !items-stretch !gap-2`} data-goal>
          <span className="flex justify-between text-sm"><span className="font-medium">Today's goal</span><span className="tabular-nums">{done} / {goal}</span></span>
          <span className="h-2 rounded bg-surface-container-highest overflow-hidden"><span className="block h-full rounded bg-primary-container" style={{ width: `${Math.min(100, (done / goal) * 100)}%` }} /></span>
          <span className="text-xs text-on-surface-variant">{done >= goal ? 'Goal reached. Well done!' : `${goal - done} to go`}</span>
        </Link>
        <Link to={due ? '/problems?revise=1' : '/progress'} className={card} data-due><Icon name="replay" className="text-2xl text-secondary" /><span className="min-w-0"><span className="block text-sm font-medium">{due ? `${due} to revise` : 'Nothing to revise'}</span><span className="block text-xs text-on-surface-variant">Questions you got wrong</span></span></Link>
        <Link to="/account" className={card}><Icon name="event" className="text-2xl text-tertiary" /><span className="min-w-0"><span className="block text-sm font-medium">{left === null ? 'Set your exam date' : left > 0 ? `${left} day${left === 1 ? '' : 's'} left` : left === 0 ? 'Exam day. Good luck!' : 'Exam date has passed'}</span><span className="block text-xs text-on-surface-variant">{left === null ? 'and see the days count down' : 'until your exam'}</span></span></Link>
        <Link to={lastOpened?.to || '/tests'} className={card}><Icon name={lastOpened ? 'play_circle' : 'assignment'} className="text-2xl text-primary" /><span className="min-w-0"><span className="block text-sm font-medium">{lastOpened ? 'Continue' : 'Take a test'}</span><span className="block text-xs text-on-surface-variant truncate">{lastOpened?.title || 'Past papers or your own mix'}</span></span></Link>
      </div>
      {ready && !user && log.length > 0 && <p className="text-xs text-on-surface-variant flex items-center gap-2"><Icon name="cloud_off" className="text-base" /><span>Your progress is saved in this browser only. <Link to="/account" className="text-primary underline">Sign in to keep it</Link></span></p>}
    </div>
  );
}

const Stat = ({ icon, value, label, color }) => (
  <Card className="p-5">
    <div className={`w-10 h-10 mb-3 rounded-lg bg-surface-container-high flex items-center justify-center ${color}`}><Icon name={icon} className="text-xl" /></div>
    <div className="text-2xl font-bold font-headline">{value}</div>
    <div className="text-sm text-on-surface-variant mt-0.5">{label}</div>
  </Card>
);

export default function Dashboard() {
  const subjects = useLoad(getSubjects, 'subjects');
  const { attempts, days } = useProgress();
  if (!subjects.data) return <Layout title="Dashboard"><DemoPlayer /><Waiting {...subjects} /></Layout>;

  const done = Object.values(attempts);
  const marked = done.filter((a) => a.correct !== null);
  const correct = marked.filter((a) => a.correct).length;
  const years = [...new Set(subjects.data.flatMap((s) => s.years))].sort((a, b) => b - a);
  const total = subjects.data.reduce((n, s) => n + s.count, 0);

  return (
    <Layout title="Dashboard">
      <DemoPlayer />
      <div className="p-4 sm:p-6 max-w-7xl mx-auto">
        <div className="mb-8">
          <h1 className="text-3xl font-bold font-headline mb-1">Welcome back!</h1>
          <p className="text-on-surface-variant">Continue your GATE preparation journey. {total.toLocaleString()} questions across {years.length} years.</p>
          <p className="text-xs text-on-surface-variant mt-1">Questions from official GATE papers, compiled by <a href="https://gateoverflow.in" target="_blank" rel="noreferrer" className="text-primary hover:underline">GATE Overflow</a>.</p>
        </div>
        <Demo />
        <Today />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <Stat icon="quiz" value={done.length} label="Attempted" color="text-primary" />
              <Stat icon="check_circle" value={correct} label="Correct" color="text-secondary" />
              <Stat icon="target" value={`${marked.length ? Math.round((correct / marked.length) * 100) : 0}%`} label="Accuracy" color="text-tertiary" />
              <Stat icon="local_fire_department" value={streak(days)} label="Streak (days)" color="text-primary" />
            </div>
            <Card className="p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-semibold font-headline">Browse by Year</h2>
                <Link to="/problems" className="text-xs text-primary hover:text-primary-container">View all →</Link>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                {years.map((y) => (
                  <Link key={y} to={`/problems?year=${y}`} className="bg-surface-container-high text-on-surface-variant hover:bg-primary-container/20 hover:text-primary transition-all text-center py-2 rounded-lg text-sm font-medium">{y}</Link>
                ))}
              </div>
            </Card>
          </div>
          <div className="space-y-6">
            {years.length > 0 && (
              <Card className="p-5 glow-primary !border-primary/20 bg-gradient-to-br from-primary-container/10 to-surface-container-low">
                <div className="w-10 h-10 rounded-lg bg-primary-container/20 flex items-center justify-center mb-4"><Icon name="play_circle" className="text-primary text-xl" /></div>
                <h2 className="font-semibold font-headline mb-1">Quick Practice</h2>
                <p className="text-xs text-on-surface-variant mb-4">Jump into GATE {years[0]} questions</p>
                <Link to={`/problems?year=${years[0]}`} className={buttonClass('primary', 'sm', 'w-full justify-center')}><Icon name="arrow_forward" />Start Session</Link>
              </Card>
            )}
            <Card className="p-5">
              <h2 className="font-semibold font-headline mb-4">Browse by Subject</h2>
              {subjects.data.map((s) => {
                const percent = Math.min(100, Math.round((done.filter((a) => a.subject === s._id).length / s.count) * 100));
                return (
                  <Link key={s._id} to={`/practice?subject=${s._id}`} className="flex items-center gap-3 p-2 rounded-lg hover:bg-surface-container-high transition-colors">
                    <Icon name="category" className="text-lg text-primary" />
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between gap-2"><span className="text-sm truncate">{s.name}</span><span className="text-[11px] text-on-surface-variant">{percent}%</span></div>
                      <div className="h-1.5 bg-surface-container-high rounded mt-1 overflow-hidden"><div className="h-full bg-primary" style={{ width: `${percent}%` }} /></div>
                    </div>
                    <Icon name="chevron_right" className="text-outline" />
                  </Link>
                );
              })}
            </Card>
            <Card className="p-5 flex gap-3 !border-secondary/20">
              <Icon name="lightbulb" className="text-secondary text-xl mt-0.5" />
              <div>
                <p className="text-sm font-medium mb-1">Study Tip</p>
                <p className="text-xs text-on-surface-variant leading-relaxed">Go back over the ones you got wrong. <Link to="/problems?incorrect=1" className="text-primary hover:underline">Open incorrect questions</Link></p>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </Layout>
  );
}
