import React, { useState, useEffect } from 'react';
import { History, PanelLeftClose, PanelLeftOpen, Plus, RefreshCw } from 'lucide-react';
import { dbApi, convApi } from '../api/client';
import type { LinkedDatabase, SchemaData, Conversation } from '../types';
import { SchemaViewer } from '../components/SchemaViewer';
import { ChatWindow } from '../components/ChatWindow';
import { ThreadHistory } from '../components/ThreadHistory';

interface DatabaseWorkspaceProps {
  database: LinkedDatabase;
  accountEmail: string;
}

export const DatabaseWorkspace: React.FC<DatabaseWorkspaceProps> = ({ database, accountEmail }) => {
  const [schema, setSchema] = useState<SchemaData | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [panel, setPanel] = useState<'history' | 'schema' | null>(() => window.matchMedia('(min-width: 1000px)').matches ? 'history' : null);
  const [sessionError, setSessionError] = useState(false);
  const [threadError, setThreadError] = useState('');
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState(false);
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [threads, setThreads] = useState<Conversation[]>([]);
  const [loadCount, setLoadCount] = useState(0);
  const busy = creating || sending || !conversation;
  const showSchema = panel === 'schema';

  const forceRefreshSchema = () => {
    setSchemaLoading(true);
    setSchemaError(null);
    dbApi.refreshSchema(database.id).then((res) => {
      setSchema(res.data);
    }).catch(() => setSchemaError('Could not load the schema. Check the database connection and try again.')).finally(() => setSchemaLoading(false));
  };

  useEffect(() => {
    let active = true;
    setConversation(null);
    setSessionError(false);
    setSchemaError(null);
    setSchema(null);
    setSchemaLoading(true);
    dbApi.getSchema(database.id).then((res) => {
      if (active) setSchema(res.data);
    }).catch(() => { if (active) setSchemaError('Could not load the schema. Check the database connection and try again.'); }).finally(() => { if (active) setSchemaLoading(false); });
    convApi.list(database.id).then(async ({ data }) => {
      if (!active) return;
      const available = data.length ? data : [(await convApi.create(database.id)).data];
      if (!active) return;
      setThreads(available);
      const url = new URL(window.location.href);
      const selected = available.find(item => item.id === url.searchParams.get('thread')) ?? available[0];
      url.searchParams.set('thread', selected.id);
      window.history.replaceState({}, '', url);
      setConversation(selected);
    }).catch(() => { if (active) setSessionError(true); });
    return () => { active = false; };
  }, [database.id, loadCount]);

  async function createThread() {
    if (busy) return;
    setCreating(true);
    setThreadError('');
    try {
      const { data } = await convApi.create(database.id);
      setThreads(previous => [data, ...previous]);
      selectThread(data);
    } catch {
      setThreadError('Could not start a new conversation. Try again.');
    } finally {
      setCreating(false);
    }
  }

  function selectThread(thread: Conversation) {
    const url = new URL(window.location.href);
    url.searchParams.set('thread', thread.id);
    window.history.replaceState({}, '', url);
    setConversation(thread);
    if (window.matchMedia('(max-width: 999px)').matches) setPanel(null);
  }

  function recordActivity(content: string) {
    if (!conversation) return;
    const compact = content.replace(/\s+/g, ' ').trim();
    const title = compact.length > 80 ? compact.slice(0, 79).trimEnd() + '…' : compact;
    const updated = {
      ...conversation,
      title: conversation.title && conversation.title !== 'New conversation' ? conversation.title : title,
      updated_at: new Date().toISOString(),
    };
    setThreads(previous => [updated, ...previous.filter(thread => thread.id !== updated.id)]);
    setConversation(current => current?.id === updated.id ? updated : current);
  }

  return (
    <div className={`workspace-shell ${panel ? 'workspace-with-panel' : ''}`} onKeyDown={event => {
      if (event.key === 'Escape' && panel) setPanel(null);
    }}>
      <div className="workspace-rail" role="group" aria-label="Workspace tools">
        <button type="button" className="schema-toggle" aria-label="New query thread" title="New query thread" disabled={busy} onClick={createThread}>
          <Plus size={20} aria-hidden="true" /><span>New</span>
        </button>
        <button type="button" className="schema-toggle" aria-label="Conversation history" title="Conversation history" aria-controls="workspace-history" aria-expanded={panel === 'history'} onClick={() => setPanel(value => value === 'history' ? null : 'history')}>
          <History size={19} aria-hidden="true" /><span>History</span>
        </button>
        <button type="button" className="schema-toggle" aria-label={showSchema ? 'Hide schema' : 'Browse schema'} title={showSchema ? 'Hide schema' : 'Browse schema'} aria-controls="workspace-schema" aria-expanded={showSchema} onClick={() => setPanel(value => value === 'schema' ? null : 'schema')}>
          {showSchema ? <PanelLeftClose size={20} aria-hidden="true" /> : <PanelLeftOpen size={20} aria-hidden="true" />}
          <span>Schema</span>
        </button>
        <button type="button" className="schema-toggle" aria-label="Refresh schema" title="Refresh schema" disabled={schemaLoading} onClick={() => { setPanel('schema'); forceRefreshSchema(); }}>
          <RefreshCw size={18} aria-hidden="true" className={schemaLoading ? 'animate-spin' : ''} />
        </button>
      </div>
      {panel && <button className="workspace-panel-backdrop" type="button" aria-label="Close sidebar" onClick={() => setPanel(null)} />}
      <div className="workspace-panel" id="workspace-history" hidden={panel !== 'history'}>
        {panel === 'history' && <ThreadHistory databaseId={database.id} threads={threads} activeId={conversation?.id} busy={busy} onSelect={selectThread} />}
      </div>
      <div className="workspace-panel" id="workspace-schema" hidden={!showSchema}>
        <SchemaViewer
          schema={schema}
          loading={schemaLoading}
          error={schemaError}
          onRefresh={forceRefreshSchema}
        />
      </div>

      {conversation ? (
        <ChatWindow
          key={conversation.id}
          conversationId={conversation.id}
          databaseName={database.display_name}
          title={conversation.title}
          onActivity={recordActivity}
          onBusy={setSending}
          threadError={threadError}
          accountEmail={accountEmail}
        />
      ) : (
        <div className="workspace-state" role={sessionError ? "alert" : "status"}>
          {sessionError ? 'Could not open this conversation. Refresh the page to try again.' : 'Loading workspace session...'}
          {sessionError && <button type="button" className="secondary-button" onClick={() => setLoadCount(count => count + 1)}>Try again</button>}
        </div>
      )}
    </div>
  );
};
