import React, { useState, useEffect } from 'react';
import { dbApi, convApi } from '../api/client';
import type { LinkedDatabase, SchemaData, Conversation } from '../types';
import { SchemaViewer } from '../components/SchemaViewer';
import { ChatWindow } from '../components/ChatWindow';

interface DatabaseWorkspaceProps {
  database: LinkedDatabase;
  mode: 'query' | 'analysis';
}

export const DatabaseWorkspace: React.FC<DatabaseWorkspaceProps> = ({ database, mode }) => {
  const [schema, setSchema] = useState<SchemaData | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [showSchema, setShowSchema] = useState(false);
  const [sessionError, setSessionError] = useState(false);
  const [conversation, setConversation] = useState<Conversation | null>(null);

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
    convApi.list(database.id, mode).then((res) => {
      if (res.data.length > 0) {
        if (active) setConversation(res.data[0]);
      } else {
        return convApi.create(database.id, mode).then((createdRes) => {
          if (active) setConversation(createdRes.data);
        });
      }
    }).catch(() => { if (active) setSessionError(true); });
    return () => { active = false; };
  }, [database.id, mode]);

  return (
    <div className="workspace-shell">
      <button className="schema-mobile-toggle" aria-expanded={showSchema} onClick={() => setShowSchema(!showSchema)}>{showSchema ? 'Hide schema' : 'Browse schema'}</button>
      <div className={`workspace-schema ${showSchema ? 'workspace-schema-open' : ''}`}>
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
          dbId={database.id}
          mode={mode}
        />
      ) : (
        <div className="flex-1 flex items-center justify-center text-slate-500 text-xs">
          {sessionError ? 'Could not open this conversation. Refresh the page to try again.' : 'Loading workspace session...'}
        </div>
      )}
    </div>
  );
};
