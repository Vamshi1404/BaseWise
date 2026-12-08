import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, Loader2 } from 'lucide-react';
import { convApi } from '../api/client';
import type { Message, QueryResultPayload } from '../types';
import { MessageItem } from './MessageItem';

interface ChatWindowProps {
  conversationId: string;
  databaseName: string;
  accountEmail: string;
  title?: string;
  threadError?: string;
  onActivity: (content: string) => void;
  onBusy: (busy: boolean) => void;
}

function readDraft(threadId: string) {
  try { return sessionStorage.getItem(`basewise-draft:${threadId}`) || ''; }
  catch { return ''; }
}
const HISTORY_PAGE_SIZE = 40;

export function ChatWindow({ conversationId, databaseName, accountEmail, title, threadError, onActivity, onBusy }: ChatWindowProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [results, setResults] = useState<Record<string, QueryResultPayload>>({});
  const [prompt, setPrompt] = useState(() => readDraft(conversationId));
  const [style, setStyle] = useState<'simple' | 'detailed'>('simple');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState(false);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [showLatest, setShowLatest] = useState(false);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [earlierError, setEarlierError] = useState(false);
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const messagesEnd = useRef<HTMLDivElement>(null);
  const sendLock = useRef(false);
  const scrollArea = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const earlierAnchor = useRef<{ height: number; top: number } | null>(null);

  useEffect(() => {
    let active = true;
    convApi.getMessages(conversationId, HISTORY_PAGE_SIZE).then(({ data }) => {
      if (!active) return;
      setMessages(data);
      setHasEarlier(data.length === HISTORY_PAGE_SIZE);
    }).catch(() => {
      if (active) setHistoryError(true);
    }).finally(() => {
      if (active) setHistoryLoading(false);
    });
    return () => { active = false; };
  }, [conversationId, historyAttempt]);

  useEffect(() => {
    try {
      const key = `basewise-draft:${conversationId}`;
      if (prompt) sessionStorage.setItem(key, prompt);
      else sessionStorage.removeItem(key);
    } catch {
      // The composer still works when browser storage is unavailable.
    }
  }, [conversationId, prompt]);

  useEffect(() => {
    if (followLatest.current) messagesEnd.current?.scrollIntoView({ block: 'end' });
  }, [messages, status]);

  useLayoutEffect(() => {
    const area = scrollArea.current;
    const anchor = earlierAnchor.current;
    if (!area || !anchor) return;
    earlierAnchor.current = null;
    area.scrollTop = anchor.top + area.scrollHeight - anchor.height;
  }, [messages]);

  async function loadEarlier() {
    if (loadingEarlier || !messages[0]) return;
    setLoadingEarlier(true);
    setEarlierError(false);
    try {
      const { data } = await convApi.getMessages(conversationId, HISTORY_PAGE_SIZE, messages[0].id);
      if (data.length && scrollArea.current) {
        followLatest.current = false;
        earlierAnchor.current = { height: scrollArea.current.scrollHeight, top: scrollArea.current.scrollTop };
        setMessages(current => [...data, ...current]);
      }
      setHasEarlier(data.length === HISTORY_PAGE_SIZE);
    } catch {
      setEarlierError(true);
    } finally {
      setLoadingEarlier(false);
    }
  }

  function send() {
    const content = prompt.trim();
    if (!content || sendLock.current || historyLoading || historyError) return;
    sendLock.current = true;
    onBusy(true);
    followLatest.current = true;
    setShowLatest(false);
    const timestamp = Date.now();
    const streamId = `stream-${timestamp}`;
    const baseMessage = { conversation_id: conversationId, created_at: new Date(timestamp).toISOString() };
    setMessages(current => [...current, { ...baseMessage, id: `prompt-${timestamp}`, role: 'user', content }]);
    setPrompt('');
    setError('');
    setStatus('Connecting…');
    setLoading(true);

    function finish() {
      sendLock.current = false;
      onBusy(false);
      setLoading(false);
      setStatus('');
      setStreamingId(null);
    }

    convApi.sendMessageStream(
      conversationId,
      content,
      style,
      setStatus,
      delta => {
        if (!delta) return;
        setStreamingId(streamId);
        setMessages(current => {
          const partial = current.find(message => message.id === streamId);
          return partial
            ? current.map(message => message.id === streamId ? { ...message, content: message.content + delta } : message)
            : [...current, { ...baseMessage, id: streamId, role: 'assistant', content: delta }];
        });
      },
      result => {
        setMessages(current => [
          ...current.filter(message => message.id !== streamId).map(message =>
            message.id === `prompt-${timestamp}` && result.user_message ? result.user_message : message),
          result.message,
        ]);
        setResults(current => ({ ...current, [result.message.id]: result }));
        onActivity(content);
        finish();
      },
      message => {
        setMessages(current => current.filter(item => item.id !== streamId));
        setError(message || 'The request failed. Try again.');
        finish();
      },
    );
  }

  const busy = loading || historyLoading;

  return (
    <section className="chat-shell" aria-label="Query notebook">
      <header className="chat-heading">
        <div>
          <h1>Query notebook</h1>
          <p>{title && title !== 'New conversation' ? title : 'Ask about your data or describe a change in plain English.'}</p>
        </div>
      </header>
      <div className="chat-scroll-frame">
        <div className="chat-scroll" ref={scrollArea} onScroll={() => {
          const area = scrollArea.current;
          if (!area) return;
          followLatest.current = area.scrollHeight - area.scrollTop - area.clientHeight < 72;
          setShowLatest(!followLatest.current);
        }}>
          <div className="notebook-entries">
          {hasEarlier && (
            <div className="earlier-messages">
              <button type="button" className="secondary-button" disabled={loadingEarlier} onClick={loadEarlier}>
                {loadingEarlier ? 'Loading earlier messages…' : 'Load earlier messages'}
              </button>
              {earlierError && <p className="history-note" role="alert">Could not load earlier messages. Try again.</p>}
            </div>
          )}
          {threadError && <p className="form-error" role="alert">{threadError}</p>}
          {historyLoading && <p className="workspace-state" role="status">Loading conversation…</p>}
          {!historyLoading && !historyError && !messages.length && <div className="notebook-empty"><h2>Ask your first question</h2></div>}
          {messages.map(message => (
            <MessageItem key={message.id} message={message} accountEmail={accountEmail} resultPayload={results[message.id] ?? message.result} streaming={message.id === streamingId} />
          ))}
          {historyError && (
            <div className="form-error" role="alert">
              <p>Could not load conversation history.</p>
              <button type="button" className="secondary-button" onClick={() => {
                setHistoryError(false);
                setHistoryLoading(true);
                setHistoryAttempt(value => value + 1);
              }}>Try again</button>
            </div>
          )}
          {loading && !streamingId && <p className="notebook-progress" role="status"><Loader2 size={16} className="animate-spin" aria-hidden="true" />{status || 'Working…'}</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div ref={messagesEnd} />
          </div>
        </div>
        {showLatest && (
          <button type="button" className="secondary-button jump-latest" onClick={() => {
            followLatest.current = true;
            setShowLatest(false);
            messagesEnd.current?.scrollIntoView({ block: 'end' });
          }}><ArrowDown size={16} aria-hidden="true" />Latest</button>
        )}
      </div>
      <footer className="chat-composer">
        <form onSubmit={event => { event.preventDefault(); send(); }}>
          <textarea
            rows={1}
            aria-label="Ask your database a question"
            placeholder={`Ask about ${databaseName} or describe a change…`}
            value={prompt}
            onChange={event => setPrompt(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send();
              }
            }}
            disabled={busy || historyError}
          />
          <select aria-label="Explanation detail" value={style} disabled={busy} onChange={event => setStyle(event.target.value as 'simple' | 'detailed')}>
            <option value="simple">Simple</option>
            <option value="detailed">Detailed</option>
          </select>
          <button type="submit" className="primary-button" disabled={!prompt.trim() || busy || historyError}>{loading ? 'Running…' : 'Run query'}</button>
        </form>
        <div className="composer-meta"><span>Database <strong>{databaseName}</strong></span><span>History saved per thread</span></div>
      </footer>
    </section>
  );
}
