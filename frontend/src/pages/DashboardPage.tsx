import React, { useState, useEffect } from 'react';
import { Database, Plus } from 'lucide-react';
import { dbApi } from '../api/client';
import type { LinkedDatabase } from '../types';
import { DatabaseCard } from '../components/DatabaseCard';

export const DashboardPage: React.FC<{ onSelectDatabase: (db: LinkedDatabase) => void; onOpenAddModal: () => void }> = ({ onSelectDatabase, onOpenAddModal }) => {
  const [databases, setDatabases] = useState<LinkedDatabase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => { dbApi.list().then(res => setDatabases(res.data)).catch(() => setError('Could not load databases. Refresh the page to try again.')).finally(() => setLoading(false)); }, []);
  const unlink = async (id: string) => { try { await dbApi.unlink(id); setDatabases(items => items.filter(db => db.id !== id)); } catch { setError('Could not unlink the database. Try again.'); } };
  return <div className="dashboard-shell">
    <div className="dashboard-heading"><div><div className="eyebrow muted-eyebrow">BASEWISE / CONNECTIONS</div><h1>Databases</h1><p>Choose a database to query or explore.</p></div><button className="primary-button dashboard-add" onClick={onOpenAddModal}><Plus size={17}/> Add database</button></div>
    <section className="database-section"><div className="section-heading"><div><h2>Connections <span className="count-pill">{loading ? '?' : databases.length}</span></h2><p>Available in your account</p></div><span className="database-section-label">DATABASE / TYPE</span></div>
      {error && <div className="form-error" role="alert">{error}</div>}
      {loading ? <div className="database-list-state">Loading databases...</div> : databases.length === 0 ? <div className="empty-databases"><Database size={22}/><h3>No databases connected</h3><p>Add a database to start querying.</p><button className="secondary-button" onClick={onOpenAddModal}><Plus size={15}/> Add database</button></div> : <div className="database-list">{databases.map(db => <DatabaseCard key={db.id} db={db} onSelect={onSelectDatabase} onUnlink={unlink}/>)}</div>}
    </section>
    <div className="dashboard-note"><span>01 / GET STARTED</span><p>Connect a database, then ask a question in Query or explore patterns in Analysis.</p></div>
  </div>;
};
