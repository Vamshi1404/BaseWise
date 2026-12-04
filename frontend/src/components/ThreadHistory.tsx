import { useEffect, useState } from 'react';
import { MessageSquare, Search } from 'lucide-react';
import { convApi } from '../api/client';
import type { Conversation } from '../types';

interface ThreadHistoryProps {
  databaseId: string;
  threads: Conversation[];
  activeId?: string;
  busy: boolean;
  onSelect: (thread: Conversation) => void;
}

export function ThreadHistory({ databaseId, threads, activeId, busy, onSelect }: ThreadHistoryProps) {
  const [search, setSearch] = useState('');
  const [response, setResponse] = useState<{ term: string; matches: Conversation[]; error?: boolean }>();
  const term = search.trim();
  const currentResponse = response?.term === term ? response : undefined;
  const matches = !term ? threads : currentResponse?.matches ?? [];

  useEffect(() => {
    if (!term) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      convApi.list(databaseId, 'all', term, controller.signal).then(({ data }) => {
        if (!controller.signal.aborted) setResponse({ term, matches: data });
      }).catch(() => {
        if (!controller.signal.aborted) setResponse({ term, matches: [], error: true });
      });
    }, 240);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [databaseId, term]);

  return (
    <aside className="thread-history" aria-label="Conversation history">
      <header className="thread-history-header">
        <h2>History</h2>
        <label className="thread-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" maxLength={160} value={search} onChange={event => setSearch(event.target.value)} aria-label="Search conversations" placeholder="Search conversations…" />
        </label>
      </header>
      <div className="thread-list">
        {term && !currentResponse && <p role="status" className="history-note">Searching…</p>}
        {currentResponse?.error && <p role="alert" className="history-note">Could not search conversations. Try again.</p>}
        {matches.length > 0 ? (
          <ul aria-label={term ? 'Search results' : 'Recent conversations'}>
            {matches.map(thread => (
              <li key={thread.id}>
                <button type="button" className="thread-list-item" aria-current={activeId === thread.id ? 'true' : undefined} disabled={busy} onClick={() => onSelect(thread)}>
                  <MessageSquare size={15} aria-hidden="true" />
                  <span>{thread.title || 'New conversation'}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (!term || (currentResponse && !currentResponse.error)) && (
          <p className="history-note">{term ? 'No matching conversations.' : 'No conversations yet.'}</p>
        )}
      </div>
    </aside>
  );
}
