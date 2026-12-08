import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CircleHelp, Cloud, Database, LockKeyhole, X, Zap } from 'lucide-react';
import { dbApi, supabaseOAuthApi } from '../api/client';
import type { DatabaseEndpoint, SupabaseProject } from '../api/client';
import type { LinkedDatabase } from '../types';
import { DatabaseConnectionForm } from './DatabaseConnectionForm';
import { connectionError, engines } from '../api/databaseConnection';
import type { Engine } from '../api/databaseConnection';
import { DatabaseProviderPicker } from './DatabaseProviderPicker';

interface Props { isOpen: boolean; onClose: () => void; onSuccess: (db: LinkedDatabase) => void; supabaseProjects: SupabaseProject[] | null; supabaseError: string | null; }
type View = 'providers' | 'engine' | 'choices' | 'neon' | 'aws';

export const AddDatabaseModal: React.FC<Props> = ({ isOpen, onClose, onSuccess, supabaseProjects, supabaseError }) => {
  const [view, setView] = useState<View>('providers');
  const [help, setHelp] = useState(false);
  const [engine, setEngine] = useState<Engine>('postgres');
  const [endpoint, setEndpoint] = useState<DatabaseEndpoint>();
  const [selectedRef, setSelectedRef] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const project = supabaseProjects?.find(p => p.ref === selectedRef);

  useEffect(() => { if (!isOpen) { setView('providers'); setHelp(false); setError(null); setPassword(''); setEndpoint(undefined); setEngine('postgres'); setSelectedRef(''); } }, [isOpen]);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [isOpen]);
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
    } catch (err) { setError(connectionError(err)); }
    finally { setLoading(false); }
  };

  const isProject = !!supabaseProjects && view === 'providers';
  const choices = view === 'providers' || view === 'choices';
  const title = isProject ? 'Choose a Supabase project'
    : view === 'engine' ? `Connect ${engines[engine].name}`
    : view === 'neon' ? 'Connect Neon' : view === 'aws' ? 'Connect AWS RDS' : 'Add a database';
  function openEngine(type: Engine, selected?: DatabaseEndpoint) {
    setEngine(type);
    setEndpoint(selected);
    setError(null);
    setView('engine');
  }
  function linked(database: LinkedDatabase) {
    onSuccess(database);
    onClose();
  }

  return (
    <dialog ref={dialogRef} aria-labelledby="connection-title"
      onCancel={event => { event.preventDefault(); if (!loading) onClose(); }} className="connection-dialog database-connector">
      <header className="connector-header">
        <div className="connection-actions">
          <button type="button" aria-label="Connection help" aria-expanded={help} onClick={() => setHelp(!help)}><CircleHelp size={19}/></button>
          <button type="button" aria-label="Close dialog" disabled={loading} onClick={onClose}><X size={19}/></button>
        </div>
        {(isProject || !choices) && <button type="button" className="connection-back" disabled={loading} onClick={() => { setView('choices'); setError(null); }}><ArrowLeft size={15}/> All connections</button>}
        <h2 id="connection-title" className="connection-title">{title}</h2>
        <p className="connection-description">{isProject ? 'Choose an authorized project and enter its database password.'
          : view === 'engine' ? 'Enter credentials for a database reachable from the BaseWise execution environment.'
            : view === 'neon' || view === 'aws' ? 'Find an existing database and fill in its connection details.'
              : 'Find a hosted database or connect directly by engine.'}</p>
      </header>
      <div className="connector-body">
        {help && <div className="connection-help" role="region" aria-label="Connection instructions">
          <strong>How to connect</strong>
          <ol><li>Choose a provider or the database engine.</li><li>Use the database endpoint, database name and a role with the permissions you need.</li><li>Test the connection before saving.</li></ol>
          <p>Private endpoints need a network path from schema inspection and SQL execution.</p>
        </div>}
        {(error || (isProject && supabaseError)) && <div role="alert" className="connection-error">{error || supabaseError}</div>}
        {isProject ? <form onSubmit={connectProject} className="connection-form">
          <label>Project<select value={selectedRef} onChange={e => { setSelectedRef(e.target.value); setError(null); }} required><option value="">{supabaseProjects.length ? 'Select a project' : 'No accessible projects found'}</option>{supabaseProjects.map(p => <option key={p.ref} value={p.ref}>{p.name} ({p.region})</option>)}</select></label>
          <label>Database password<input type="password" autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} required /></label>
          <p className="connection-hint"><LockKeyhole size={14}/> Credentials are encrypted when saved.</p>
          {project && !project.pooler_host && <div className="connection-warning"><p>Session pooler details are unavailable. Reauthorize or use a PostgreSQL URL.</p>
            <button type="button" className="connection-retry" onClick={startSupabase} disabled={loading}>Reconnect Supabase</button></div>}
          <button className="primary-button connection-submit" disabled={loading || !selectedRef || !project?.pooler_host}>{loading ? 'Connecting?' : 'Connect project'}<ArrowRight size={17}/></button>
        </form> : view === 'engine' ? (
          <DatabaseConnectionForm key={`${engine}-${endpoint?.id ?? 'manual'}`} engine={engine} endpoint={endpoint} onSuccess={linked} onBusy={setLoading} />
        ) : view === 'neon' || view === 'aws' ? (
          <DatabaseProviderPicker key={view} provider={view} onBusy={setLoading} onPick={selected => openEngine(selected.db_type, selected)} />
        ) : (
          <div className="connector-sections">
            <section aria-labelledby="provider-heading">
              <h3 id="provider-heading">Cloud providers</h3>
              <div className="provider-grid">
                <button type="button" className="provider-option" disabled={loading} onClick={startSupabase}><span className="provider-icon supabase-icon" aria-hidden="true"><Zap size={19} /></span><span><strong>Supabase</strong><small>Sign in</small></span><ArrowRight size={16} /></button>
                <button type="button" className="provider-option" disabled={loading} onClick={() => { setError(null); setView('neon'); }}><span className="provider-icon" aria-hidden="true"><Zap size={19} /></span><span><strong>Neon</strong><small>Find projects</small></span><ArrowRight size={16} /></button>
                <button type="button" className="provider-option" disabled={loading} onClick={() => { setError(null); setView('aws'); }}><span className="provider-icon" aria-hidden="true"><Cloud size={19} /></span><span><strong>AWS RDS</strong><small>Find instances</small></span><ArrowRight size={16} /></button>
              </div>
            </section>
            <section aria-labelledby="engine-heading">
              <h3 id="engine-heading">Connect by engine</h3>
              <div className="provider-grid">
                {(Object.keys(engines) as Engine[]).map(type => <button key={type} type="button" className="provider-option" disabled={loading} onClick={() => openEngine(type)}>
                  <span className="provider-icon" data-engine={type} aria-hidden="true"><Database size={19} /></span>
                  <span><strong>{engines[type].name}</strong><small>Host or URL</small></span><ArrowRight size={16} />
                </button>)}
              </div>
            </section>
          </div>
        )}
      </div>
    </dialog>
  );
};
