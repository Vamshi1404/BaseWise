import React, { lazy, Suspense, useState, useEffect } from 'react';
import { authApi, dbApi, supabaseOAuthApi } from './api/client';
import type { SupabaseProject } from './api/client';
import type { User, LinkedDatabase } from './types';
import { Navbar } from './components/Navbar';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { DashboardPage } from './pages/DashboardPage';
import { AddDatabaseModal } from './components/AddDatabaseModal';
import { WorkspaceSettings } from './components/WorkspaceSettings';
import type { Preferences } from './components/WorkspaceSettings';

const appearanceKey = 'basewise-appearance';
const DatabaseWorkspace = lazy(() => import('./pages/DatabaseWorkspace').then(module => ({ default: module.DatabaseWorkspace })));

function readPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(appearanceKey) || '{}');
    return {
      theme: saved?.theme === 'dark' || saved?.theme === 'system' ? saved.theme : 'light',
      textSize: saved?.textSize === 'standard' || saved?.textSize === 'extra-large' ? saved.textSize : 'large',
    };
  } catch {
    return { theme: 'light', textSize: 'large' };
  }
}

export const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [authView, setAuthView] = useState<'login' | 'register'>('login');
  const [activeDb, setActiveDb] = useState<LinkedDatabase | null>(null);
  const [restoringWorkspace, setRestoringWorkspace] = useState(false);
  const [workspaceNotice, setWorkspaceNotice] = useState('');
  const [preferences, setPreferences] = useState(readPreferences);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [supabaseProjects, setSupabaseProjects] = useState<SupabaseProject[] | null>(null);
  const [supabaseError, setSupabaseError] = useState<string | null>(null);

  const checkAuth = () => {
    const token = localStorage.getItem('access_token');
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }

    authApi.me()
      .then((res) => setUser(res.data))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    checkAuth();
    function expireSession() {
      setUser(null);
      setActiveDb(null);
      setSettingsOpen(false);
      setIsAddModalOpen(false);
      setRestoringWorkspace(false);
      setAuthView('login');
    }
    window.addEventListener('basewise-session-expired', expireSession);
    return () => window.removeEventListener('basewise-session-expired', expireSession);
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get('db');
    if (!user || !id) return;
    const controller = new AbortController();
    setRestoringWorkspace(true);
    dbApi.get(id, controller.signal).then(({ data }) => {
      if (!controller.signal.aborted) setActiveDb(data);
    }).catch(() => {
      if (!controller.signal.aborted) {
        setWorkspaceNotice('Could not reopen that database. Choose a connection to continue.');
        url.searchParams.delete('db');
        url.searchParams.delete('thread');
        window.history.replaceState({}, '', url);
      }
    }).finally(() => {
      if (!controller.signal.aborted) setRestoringWorkspace(false);
    });
    return () => controller.abort();
  }, [user]);

  useEffect(() => {
    document.documentElement.dataset.theme = preferences.theme;
    document.documentElement.dataset.textSize = preferences.textSize;
    try { localStorage.setItem(appearanceKey, JSON.stringify(preferences)); } catch { /* Apply for this session only. */ }
  }, [preferences]);

  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has('code') && !params.has('error')) return;
    const saved = sessionStorage.getItem('basewise_supabase_oauth');
    if (!saved) return;
    sessionStorage.removeItem('basewise_supabase_oauth');
    window.history.replaceState({}, '', window.location.pathname);
    setIsAddModalOpen(true);
    try {
      const session = JSON.parse(saved);
      if (params.get('state') !== session.state || Date.now() - session.created > 600000) throw new Error('Authorization session is invalid or expired. Please connect again.');
      if (params.get('error')) throw new Error('Supabase authorization was cancelled or denied.');
      const code = params.get('code');
      if (!code) throw new Error('Supabase did not return an authorization code.');
      supabaseOAuthApi.projects(code, session.verifier).then(res => setSupabaseProjects(res.data)).catch(() => setSupabaseError('Could not retrieve Supabase projects. Please connect again.'));
    } catch (err) { setSupabaseError(err instanceof Error ? err.message : 'Authorization failed.'); }
  }, [user]);

  const handleLogout = () => {
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    setUser(null);
    selectDatabase(null);
    setRestoringWorkspace(false);
  };

  function selectDatabase(database: LinkedDatabase | null) {
    const url = new URL(window.location.href);
    url.searchParams.delete('thread');
    if (database) url.searchParams.set('db', database.id);
    else url.searchParams.delete('db');
    window.history.replaceState({}, '', url);
    setWorkspaceNotice('');
    setActiveDb(database);
  }

  if (loading) {
    return (
      <div className="app-loading" role="status">Loading…</div>
    );
  }

  if (!user) {
    return authView === 'login' ? (
      <LoginPage
        onLoginSuccess={checkAuth}
        onSwitchToRegister={() => setAuthView('register')}
      />
    ) : (
      <RegisterPage
        onRegisterSuccess={checkAuth}
        onSwitchToLogin={() => setAuthView('login')}
      />
    );
  }

  return (
    <div className="app-canvas">
      <div className="app-frame signed-in-frame">
      <Navbar
        user={user}
        activeDb={activeDb}
        onSettings={() => setSettingsOpen(true)}
        onLogout={handleLogout}
        onSelectDbClick={() => selectDatabase(null)}
      />

      <main className={activeDb ? "app-main app-main-workspace" : "app-main"}>
        {restoringWorkspace ? <p className="workspace-state" role="status">Opening your notebook…</p> : activeDb ? (
          <Suspense fallback={<p className="workspace-state" role="status">Opening your notebook…</p>}>
            <DatabaseWorkspace key={activeDb.id} database={activeDb} accountEmail={user.email} />
          </Suspense>
        ) : (
          <>
            {workspaceNotice && <p className="workspace-state" role="status">{workspaceNotice}</p>}
            <DashboardPage onSelectDatabase={selectDatabase} onOpenAddModal={() => setIsAddModalOpen(true)} />
          </>
        )}
      </main>
      </div>

      {settingsOpen && <WorkspaceSettings preferences={preferences} onChange={setPreferences} onClose={() => setSettingsOpen(false)} />}
      <AddDatabaseModal
        isOpen={isAddModalOpen}
        onClose={() => { setIsAddModalOpen(false); setSupabaseProjects(null); setSupabaseError(null); }}
        supabaseProjects={supabaseProjects}
        supabaseError={supabaseError}
        onSuccess={selectDatabase}
      />
    </div>
  );
};

export default App;
