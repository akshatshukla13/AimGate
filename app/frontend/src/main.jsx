import '@fontsource-variable/inter';
import '@fontsource-variable/manrope';
import './styles.css';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { startAccount } from './account.js';
import { getCatalog, getQuestion, getSubjects } from './api.js';
import { Waiting } from './components/ui.jsx';

/** Each page is its own small script. After an update an open tab may ask for an old one: load the new site once. */
const page = (load) => {
  const get = () => load().then((m) => { sessionStorage.removeItem('reloaded'); return m; }).catch((error) => {
    if (sessionStorage.getItem('reloaded')) throw error;
    sessionStorage.setItem('reloaded', '1');
    window.location.reload();
    return new Promise(() => {});
  });
  return Object.assign(lazy(get), { early: load });
};
const Account = page(() => import('./pages/Account.jsx'));
const Chat = page(() => import('./pages/Chat.jsx'));
const Dashboard = page(() => import('./pages/Dashboard.jsx'));
const Practice = page(() => import('./pages/Practice.jsx'));
const Problems = page(() => import('./pages/Problems.jsx'));
const Progress = page(() => import('./pages/Progress.jsx'));
const Solve = page(() => import('./pages/Solve.jsx'));
const TestResult = page(() => import('./pages/TestResult.jsx'));
const TestRun = page(() => import('./pages/TestRun.jsx'));
const Tests = page(() => import('./pages/Tests.jsx'));

startAccount();
// Needed by nearly every page: ask now, while the page's own script is still loading.
const [, opened] = window.location.pathname.match(/^\/solve\/([\w.-]+)$/) || [];
if (opened) getQuestion(opened).catch(() => {});
getCatalog().catch(() => {});
getSubjects().catch(() => {});
window.addEventListener('load', () => setTimeout(() => [Problems, Solve, Practice, Tests].forEach((p) => p.early().catch(() => {})), 1500));

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <Suspense fallback={<div className="min-h-screen bg-background flex items-center justify-center"><Waiting /></div>}>
      <Routes>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/practice" element={<Practice />} />
        <Route path="/problems" element={<Problems />} />
        <Route path="/solve/:id" element={<Solve />} />
        <Route path="/chat" element={<Chat />} />
        <Route path="/chat/:id" element={<Chat />} />
        <Route path="/tests" element={<Tests />} />
        <Route path="/tests/:id" element={<TestResult />} />
        <Route path="/test" element={<TestRun />} />
        <Route path="/progress" element={<Progress />} />
        <Route path="/account" element={<Account />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
);
