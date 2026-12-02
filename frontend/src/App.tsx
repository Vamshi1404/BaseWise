import React, { useState, useEffect } from 'react';
import { authApi, supabaseOAuthApi } from './api/client';
import type { SupabaseProject } from './api/client';
import type { User, LinkedDatabase } from './types';
import { Navbar } from './components/Navbar';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { DashboardPage } from './pages/DashboardPage';
import { DatabaseWorkspace } from './pages/DatabaseWorkspace';
import { AddDatabaseModal } from './components/AddDatabaseModal';

export const App: React.FC = () => {
  const [user, setUser] = useState<User | null>(null);
  const [authView, setAuthView] = useState<'login' | 'register'>('login');
  const [activeDb, setActiveDb] = useState<LinkedDatabase | null>(null);
  const [mode, setMode] = useState<'query' | 'analysis'>('query');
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
  }, []);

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
    setActiveDb(null);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B0F17] flex items-center justify-center text-cyan-400 text-xs font-mono">
        Initializing Basewise Platform...
      </div>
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
    <div className="min-h-screen bg-[#141514] text-slate-100 font-sans flex flex-col">
      <Navbar
        user={user}
        activeDb={activeDb}
        mode={mode}
        onModeChange={setMode}
        onLogout={handleLogout}
        onSelectDbClick={() => setActiveDb(null)}
      />

      <main className="flex-1 overflow-hidden">
        {activeDb ? (
          <DatabaseWorkspace
            database={activeDb}
            mode={mode}
          />
        ) : (
          <DashboardPage
            onSelectDatabase={(db) => setActiveDb(db)}
            onOpenAddModal={() => setIsAddModalOpen(true)}
          />
        )}
      </main>

      <AddDatabaseModal
        isOpen={isAddModalOpen}
        onClose={() => { setIsAddModalOpen(false); setSupabaseProjects(null); setSupabaseError(null); }}
        supabaseProjects={supabaseProjects}
        supabaseError={supabaseError}
        onSuccess={(newDb) => setActiveDb(newDb)}
      />
    </div>
  );
};

export default App;
