import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { SchemaData, TableSchema } from '../types';

interface SchemaViewerProps {
  schema: SchemaData | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

export function SchemaViewer({ schema, loading, error, onRefresh }: SchemaViewerProps) {
  const [search, setSearch] = useState('');
  const [expandedTables, setExpandedTables] = useState<Record<string, boolean>>({});
  const tables = schema?.tables.filter(table => table.name.toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  const scanned = schema?.scanned_at ? new Date(schema.scanned_at) : null;

  return (
    <aside className="schema-panel" aria-label="Database schema">
      <header className="schema-header">
        <div className="schema-title">
          <div>
            <h2>Schema</h2>
            {schema && <p>{schema.tables.length} {schema.tables.length === 1 ? 'table' : 'tables'}</p>}
          </div>
        </div>
        <input type="search" placeholder="Filter tables…" aria-label="Filter tables" value={search} onChange={event => setSearch(event.target.value)} />
      </header>
      <div className="schema-list">
        {loading ? <p className="schema-state" role="status">Loading schema…</p> :
          error ? <div className="form-error" role="alert"><p>{error}</p><button type="button" className="text-action" onClick={onRefresh}>Try again</button></div> :
          tables.length === 0 ? <p className="schema-state">{search.trim() ? 'No matching tables' : 'No tables found'}</p> :
          tables.map(table => (
            <SchemaTable
              key={table.name}
              table={table}
              expanded={!!expandedTables[table.name]}
              onToggle={() => setExpandedTables(previous => ({ ...previous, [table.name]: !previous[table.name] }))}
            />
          ))}
      </div>
      {scanned && !Number.isNaN(scanned.valueOf()) && (
        <footer className="schema-footer">
          <span>Scanned <time dateTime={scanned.toISOString()} title={scanned.toLocaleString()}>{scanned.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time></span>
        </footer>
      )}
    </aside>
  );
}

function SchemaTable({ table, expanded, onToggle }: { table: TableSchema; expanded: boolean; onToggle: () => void }) {
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <div className="schema-table">
      <button type="button" aria-expanded={expanded} onClick={onToggle} className="schema-table-toggle">
        <Chevron size={14} aria-hidden="true" />
        <span title={table.name}>{table.name}</span>
        {table.row_count != null && <small title="Approximate row count">~{table.row_count.toLocaleString()}</small>}
      </button>
      {expanded && (
        <ul className="schema-columns">
          {table.columns.map(column => {
            const reference = table.foreign_keys?.find(key => key.column === column.name);
            const kind = [column.primary_key && 'PK', reference && 'FK'].filter(Boolean).join(' ');
            return (
              <li key={column.name}>
                <span title={column.name}>{column.name}</span>
                <span title={reference ? `References ${reference.references_table}.${reference.references_column}` : column.type}>{column.type}{kind && ` · ${kind}`}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
