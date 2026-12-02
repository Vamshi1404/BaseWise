import React from 'react';
import { ArrowUpRight, Database, Trash2 } from 'lucide-react';
import type { LinkedDatabase } from '../types';

export const DatabaseCard: React.FC<{ db: LinkedDatabase; onSelect: (db: LinkedDatabase) => void; onUnlink: (id: string) => void }> = ({ db, onSelect, onUnlink }) => <div className="database-row">
  <button className="database-row-main" onClick={() => onSelect(db)}><span className="database-row-icon"><Database size={18}/></span><span className="database-row-name"><strong>{db.display_name}</strong><small>{db.last_schema_scan_at ? `Schema scanned ${new Date(db.last_schema_scan_at).toLocaleDateString()}` : 'Schema not scanned'}</small></span><span className="database-row-type">{db.db_type}</span><ArrowUpRight size={17} className="database-row-arrow"/></button>
  <button className="database-row-remove" aria-label={`Unlink ${db.display_name}`} title="Unlink database" onClick={() => { if (confirm(`Unlink ${db.display_name}? Its saved conversations will also be permanently deleted.`)) onUnlink(db.id); }}><Trash2 size={16}/></button>
</div>;
