import { useState } from 'react';
import { Activity, ArrowUpRight, Database, Trash2 } from 'lucide-react';
import { dbApi } from '../api/client';
import { connectionError } from '../api/databaseConnection';
import type { LinkedDatabase } from '../types';

export function DatabaseCard({ db, onSelect, onUnlink }: {
  db: LinkedDatabase;
  onSelect: (db: LinkedDatabase) => void;
  onUnlink: (id: string) => void;
}) {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ status: string; message: string }>();

  async function testConnection() {
    setTesting(true);
    setResult(undefined);
    try {
      const { data } = await dbApi.test(db.id);
      setResult(data);
    } catch (error) {
      setResult({ status: 'failed', message: connectionError(error) });
    } finally {
      setTesting(false);
    }
  }

  return <div>
    <div className="database-row">
      <button className="database-row-main" onClick={() => onSelect(db)}>
        <span className="database-row-icon"><Database size={18} /></span>
        <span className="database-row-name"><strong>{db.display_name}</strong>
          <small>{db.last_schema_scan_at ? `Schema scanned ${new Date(db.last_schema_scan_at).toLocaleDateString()}` : 'Schema not scanned'}</small>
        </span>
        <span className="database-row-type">{db.db_type}</span>
        <ArrowUpRight size={17} className="database-row-arrow" />
      </button>
      <button className="database-row-test" aria-label={`Test connection to ${db.display_name}`} title="Test connection"
        disabled={testing} onClick={testConnection}><Activity size={16} /></button>
      <button className="database-row-remove" aria-label={`Unlink ${db.display_name}`} title="Unlink database" onClick={() => {
        if (confirm(`Unlink ${db.display_name}? Its saved conversations will also be permanently deleted.`)) onUnlink(db.id);
      }}><Trash2 size={16} /></button>
    </div>
    {testing && <p className="database-test-status" role="status">Checking schema access and SQL execution…</p>}
    {result && <p className="database-test-status" data-connection-status={result.status}
      role={result.status === 'success' ? 'status' : 'alert'}>{result.message}</p>}
  </div>;
}
