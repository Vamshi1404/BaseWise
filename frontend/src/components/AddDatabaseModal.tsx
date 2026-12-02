import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, CircleHelp, Database, LockKeyhole, X } from 'lucide-react';
import { dbApi, supabaseOAuthApi } from '../api/client';
import type { SupabaseProject } from '../api/client';
import type { LinkedDatabase } from '../types';

interface Props { isOpen: boolean; onClose: () => void; onSuccess: (db: LinkedDatabase) => void; supabaseProjects: SupabaseProject[] | null; supabaseError: string | null; }
type View = 'providers' | 'manual' | 'choices';

export const AddDatabaseModal: React.FC<Props> = ({ isOpen, onClose, onSuccess, supabaseProjects, supabaseError }) => {
  const [view, setView] = useState<View>('providers');
  const [help, setHelp] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [selectedRef, setSelectedRef] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const project = supabaseProjects?.find(p => p.ref === selectedRef);

  useEffect(() => { if (!isOpen) { setView('providers'); setHelp(false); setError(null); setPassword(''); setUrl(''); setName(''); setSelectedRef(''); } }, [isOpen]);
  if (!isOpen) return null;

  const startSupabase = async () => {
    setError(null); setLoading(true);
    try {
      const { data } = await supabaseOAuthApi.config();
      if (!data.configured) throw new Error('Supabase sign-in is not configured on this server. Ask the BaseWise administrator to set up OAuth.');
      const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
      const verifier = random(), state = random();
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      const challenge = btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      sessionStorage.setItem('basewise_supabase_oauth', JSON.stringify({ state, verifier, created: Date.now() }));
      const params = new URLSearchParams({ client_id: data.client_id, redirect_uri: data.redirect_uri, response_type: 'code', state, code_challenge: challenge, code_challenge_method: 'S256' });
      window.location.assign(`https://api.supabase.com/v1/oauth/authorize?${params}`);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not open Supabase. Try again.'); setLoading(false); }
  };

  const connectProject = async (event: React.FormEvent) => {
    event.preventDefault(); setError(null);
    if (!project || !password) { setError('Choose a project and enter its database password.'); return; }
    if (!project.pooler_host || !/^[a-z0-9-]+\.pooler\.supabase\.com$/i.test(project.pooler_host) || !/^[a-z0-9-]+$/i.test(project.ref)) {
      setError('Session pooler details were not returned. Reconnect Supabase to refresh project details, or use a manual connection string.'); return;
    }
    setLoading(true);
    try {
      const connection = `postgresql://postgres.${project.ref}:${encodeURIComponent(password)}@${project.pooler_host}:5432/postgres`;
      const result = await dbApi.link({ display_name: project.name, connection_url: connection, db_type: 'postgres' });
      setPassword(''); onSuccess(result.data); onClose();
    } catch { setError('Could not connect. Check the database password and try again. If the project password was recently changed, wait a moment and retry.'); }
    finally { setLoading(false); }
  };

  const connectManual = async (event: React.FormEvent) => {
    event.preventDefault(); setError(null);
    if (!name.trim() || !url.trim()) { setError('Enter a name and connection string.'); return; }
    if (!/^postgres(?:ql)?(?:\+psycopg2)?:\/\//i.test(url.trim())) { setError('Enter a PostgreSQL connection string beginning with postgresql://. Project URLs and API keys cannot be used here.'); return; }
    setLoading(true);
    try { const result = await dbApi.link({ display_name: name.trim(), connection_url: url.trim(), db_type: 'postgres' }); setUrl(''); onSuccess(result.data); onClose(); }
    catch { setError('Could not connect. Check the connection string, password, and database network access.'); }
    finally { setLoading(false); }
  };

  const isProject = !!supabaseProjects && view === 'providers';
  return <div className="connection-overlay fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in">
    <div role="dialog" aria-modal="true" aria-labelledby="connection-title" className="connection-dialog provider-dialog relative w-full max-w-lg rounded-2xl p-6 sm:p-8">
      <div className="connection-actions">
        <button type="button" aria-label="Connection help" aria-expanded={help} onClick={() => setHelp(!help)}><CircleHelp size={19}/></button>
        <button type="button" aria-label="Close dialog" onClick={onClose}><X size={19}/></button>
      </div>
      {(view === 'manual' || isProject) && <button type="button" className="connection-back" onClick={() => { setView('choices'); setError(null); }}><ArrowLeft size={15}/> {isProject ? 'Choose another method' : 'Back'}</button>}
      <div className="connection-kicker"><Database size={15}/> DATA CONNECTION</div>
      <h2 id="connection-title" className="connection-title">{isProject ? 'Choose your project' : view === 'manual' ? 'Connect with a URL' : 'Connect your data'}</h2>
      <p className="connection-description">{isProject ? 'Select a Supabase project and enter its database password.' : view === 'manual' ? 'Add a PostgreSQL database using its connection string.' : 'Choose where your database lives to get started.'}</p>
      {help && <div className="connection-help" role="region" aria-label="Connection instructions"><strong>How to connect</strong>{isProject ? <ol><li>Choose the project you authorized.</li><li>Enter its database password, then select Connect project.</li><li>If the pooler is unavailable, enable Database read access and authorize again, or use a connection string.</li></ol> : view === 'manual' ? <ol><li>Open your database provider and copy its PostgreSQL connection string.</li><li>For Supabase, choose Connect ? Session pooler.</li><li>Replace the password placeholder and paste the completed string below.</li></ol> : <ol><li>Select Supabase and sign in to your account.</li><li>Approve the requested access and choose a project.</li><li>Enter the database password to complete the connection.</li></ol>}<p>Keep passwords and connection strings private.</p></div>}
      {(error || supabaseError) && <div role="alert" className="connection-error">{error || supabaseError}</div>}
      {isProject ? <form onSubmit={connectProject} className="connection-form">
        <label>Project<select value={selectedRef} onChange={e => { setSelectedRef(e.target.value); setError(null); }} required><option value="">{supabaseProjects.length ? 'Select a project' : 'No accessible projects found'}</option>{supabaseProjects.map(p => <option key={p.ref} value={p.ref}>{p.name} ({p.region})</option>)}</select></label>
        <label>Database password<input type="password" autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} required placeholder="Enter your database password"/></label>
        <p className="connection-hint"><LockKeyhole size={14}/> Your database password is required by Supabase and encrypted at rest.</p>
        {project && !project.pooler_host && <div className="connection-warning"><p>{project.pooler_status === 'permission_denied' ? 'Supabase denied access to pooler settings. Reauthorize after checking the OAuth permissions.' : 'Pooler details could not be obtained. Reconnect Supabase to refresh them, or use the manual option.'}</p><button type="button" className="connection-retry" onClick={startSupabase} disabled={loading}>Reconnect Supabase</button></div>}
        <button className="primary-button connection-submit" disabled={loading || !selectedRef || !project?.pooler_host}>{loading ? 'Connecting...' : 'Connect project'}<ArrowRight size={17}/></button>
        <button type="button" className="connection-manual" onClick={() => { setView('manual'); setError(null); }}>Connect with API / URL instead <ArrowRight size={15}/></button>
      </form> : view === 'manual' ? <form onSubmit={connectManual} className="connection-form">
        <label>Display name<input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. My database" required /></label>
        <label>PostgreSQL connection string<input type="password" autoComplete="off" value={url} onChange={e => setUrl(e.target.value)} placeholder="postgresql://..." required /></label>
        <p className="connection-hint"><LockKeyhole size={14}/> Connection details are encrypted at rest.</p>
        <button className="primary-button connection-submit" disabled={loading}>{loading ? 'Connecting...' : 'Connect database'}<ArrowRight size={17}/></button>
      </form> : <>
        <div className="provider-grid">
          <button type="button" className="provider-option" disabled={loading} onClick={startSupabase}><span className="provider-icon supabase-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26"><path fill="currentColor" d="M13.1 1 3 13.2h7.4L9.9 23 21 9.9h-7.5z"/></svg></span><span><strong>Supabase</strong><small>Sign in and choose a project</small></span><ArrowRight size={17}/></button>
          <div className="provider-option provider-disabled" aria-label="MySQL coming soon"><span className="provider-icon mysql-icon" aria-hidden="true">my<span>SQL</span></span><span><strong>MySQL</strong><small>Coming soon</small></span></div>
        </div>
        <div className="provider-footer"><span>Have a connection string?</span><button type="button" className="connection-manual" onClick={() => { setView('manual'); setError(null); }}>Connect with API / URL <ArrowRight size={15}/></button></div>
      </>}
    </div>
  </div>;
};
