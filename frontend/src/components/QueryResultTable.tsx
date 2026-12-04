import React, { useState } from 'react';
import { ArrowUpDown } from 'lucide-react';

interface QueryResultTableProps {
  rows?: Record<string, any>[] | null;
  rowCount?: number;
  rowsAffected?: number;
  operationType?: 'read' | 'write' | 'ddl';
  executionMs?: number;
}

export const QueryResultTable: React.FC<QueryResultTableProps> = ({
  rows,
  rowCount = rows?.length ?? 0,
  rowsAffected = 0,
  operationType = 'read',
  executionMs,
}) => {
  const [filter, setFilter] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState(true);

  if (operationType !== 'read') {
    return (
      <div className="result-status">
        <div>
          <span className="font-semibold uppercase mr-2">
            {operationType} OK
          </span>
          <span>{rowsAffected} row(s) affected</span>
        </div>
        {executionMs != null && <span>{executionMs} ms</span>}
      </div>
    );
  }

  if (!rows || rows.length === 0) {
    return (
      <div className="result-status">
        Query executed cleanly but returned 0 rows.
      </div>
    );
  }

  const columns = Object.keys(rows[0]);

  // Filtering
  const filtered = rows.filter((r) =>
    columns.some((col) =>
      String(r[col] ?? '').toLowerCase().includes(filter.toLowerCase())
    )
  );

  // Sorting
  const sorted = [...filtered].sort((a, b) => {
    if (!sortCol) return 0;
    const valA = a[sortCol];
    const valB = b[sortCol];

    if (valA === valB) return 0;
    if (valA === null || valA === undefined) return 1;
    if (valB === null || valB === undefined) return -1;

    if (typeof valA === 'number' && typeof valB === 'number') {
      return sortAsc ? valA - valB : valB - valA;
    }
    return sortAsc
      ? String(valA).localeCompare(String(valB))
      : String(valB).localeCompare(String(valA));
  });

  const handleSort = (col: string) => {
    if (sortCol === col) {
      setSortAsc(!sortAsc);
    } else {
      setSortCol(col);
      setSortAsc(true);
    }
  };

  const exportCsv = () => {
    const csvCell = (value: unknown) => {
      const text = String(value ?? '');
      const literal = typeof value === 'string' && /^[\s\uFEFF]*[=+\-@]/.test(text) ? "'" + text : text;
      return `"${literal.replace(/"/g, '""')}"`;
    };
    const header = columns.map(csvCell).join(',');
    const body = sorted
      .map((r) => columns.map((c) => csvCell(r[c])).join(','))
      .join('\n');
    const blob = new Blob([`${header}\n${body}`], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `query_result_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="result-table">
      {/* Table controls */}
      <div className="result-controls">
        <input
          type="search"
          placeholder="Filter rows…"
          aria-label="Filter results"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />

        <div className="result-meta">
          <span>
            Showing <strong>{sorted.length}</strong> of {rowCount} rows
          </span>
          {executionMs != null && <span>{executionMs} ms</span>}
          <button
            onClick={exportCsv}
            className="secondary-button"
            disabled={sorted.length === 0}
          >
            Export CSV
          </button>
        </div>
      </div>

      {/* Table body */}
      <div className="result-scroll" role="region" aria-label="Query results" tabIndex={0}>
        <table>
          <thead>
            <tr>
              {columns.map((col) => (
                <th
                  key={col}
                  aria-sort={sortCol === col ? (sortAsc ? 'ascending' : 'descending') : 'none'}
                >
                  <button type="button" onClick={() => handleSort(col)}>
                    <span>{col}</span>
                    <ArrowUpDown size={12} aria-hidden="true" />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 && <tr><td colSpan={columns.length}>No matching rows.</td></tr>}
            {sorted.map((row, idx) => (
              <tr key={idx}>
                {columns.map((col) => (
                  <td key={col} data-numeric={typeof row[col] === 'number'}>
                    {row[col] === null ? (
                      <em>null</em>
                    ) : (
                      String(row[col])
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
