import { useId, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Message, StoredQueryResult } from '../types';
import { useChartFit } from '../hooks/useChartFit';
import { ConfidenceBadge } from './ConfidenceBadge';
import { QueryResultTable } from './QueryResultTable';
import { ChartRenderer } from './ChartRenderer';
import { ReplyMarkdown } from './ReplyMarkdown';

interface MessageItemProps {
  message: Message;
  accountEmail: string;
  resultPayload?: StoredQueryResult | null;
  streaming?: boolean;
}

export function MessageItem({ message, accountEmail, resultPayload, streaming }: MessageItemProps) {
  const [copyStatus, setCopyStatus] = useState('');
  const [showSql, setShowSql] = useState(false);
  const [showReason, setShowReason] = useState(false);
  const reasonId = useId();
  const chart = message.chart_data || resultPayload?.chart_data;
  const chartTitle = chart?.title;
  const charts = chart ? [chart, ...(chart.additional_charts ?? [])] : [];
  const showResults = resultPayload?.status === 'success' && (
    resultPayload.results != null || (
      message.sql_generated && !!resultPayload.operation_type && resultPayload.operation_type !== 'read'
    )
  );
  const showOutput = chart || showResults;
  const showDetails = message.content || message.sql_generated || message.reasoning || resultPayload?.rows_unavailable || resultPayload?.rows_truncated;
  const split = !!(showDetails && showOutput);
  const { bodyRef, outputRef, fullWidth } = useChartFit(split && !!chart);
  const content = message.content.trim();
  const error = resultPayload?.status === 'error' ? resultPayload.error || 'The query did not complete.' : undefined;
  const structured = !!(showOutput || message.sql_generated);
  const executionMs = resultPayload?.status === 'success' ? resultPayload.execution_ms : undefined;

  async function copySql() {
    if (!message.sql_generated) return;
    try {
      await navigator.clipboard.writeText(message.sql_generated);
      setCopyStatus('Copied');
    } catch {
      setCopyStatus('Could not copy SQL');
    }
  }

  if (message.role === 'user') {
    return (
      <article className="notebook-question">
        <div><strong>{accountEmail}</strong><time dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time></div>
        <p>{message.content}</p>
      </article>
    );
  }

  return (
    <article className={structured ? 'notebook-result' : 'notebook-result notebook-reply'} aria-label={chartTitle || 'Response'}>
      <div ref={bodyRef} className={split ? 'notebook-result-body notebook-result-columns' : 'notebook-result-body'} data-wide-charts={fullWidth || undefined}>
        {showDetails && (
          <div className="notebook-result-details">
            {content && content !== error && (
              <div className="message-answer">
                <ReplyMarkdown takeaway={structured}>{message.content}</ReplyMarkdown>
                {streaming && <span className="typing-caret" aria-hidden="true" />}
              </div>
            )}
            {error && <p className="form-error" role="alert">{error}</p>}
            {resultPayload?.rows_unavailable && <p className="history-note">The saved result rows are unavailable.</p>}
            {resultPayload?.rows_truncated && <p className="history-note">Only part of this result was saved because it exceeded the history limit.</p>}
            {message.sql_generated && (
              <section className="sql-block" aria-label="Generated SQL">
                <button type="button" className="secondary-button" aria-expanded={showSql} onClick={() => setShowSql(value => !value)}>{showSql ? 'Hide SQL' : 'Show SQL'}</button>
                {showSql && (
                  <div className="sql-content">
                    <pre tabIndex={0} aria-label="SQL statement"><code>{message.sql_generated}</code></pre>
                    <button type="button" className="secondary-button" onClick={copySql}>Copy SQL</button>
                    {copyStatus && <p className="sql-copy-status" role="status">{copyStatus}</p>}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
        {showOutput && (
          <div ref={outputRef} className="notebook-result-output">
            {charts.map((spec, index) => (spec.type !== 'table' || index > 0 || !showResults) && (
              <ChartRenderer key={index} spec={spec.summary?.trim() === content ? { ...spec, summary: undefined } : spec} />
            ))}
            {showResults && (
              <QueryResultTable
                rows={resultPayload.results}
                rowCount={resultPayload.row_count}
                rowsAffected={resultPayload.rows_affected}
                operationType={resultPayload.operation_type}
              />
            )}
          </div>
        )}
      </div>
      {structured && (message.reasoning || executionMs != null || message.confidence_score != null) && (
        <footer className="notebook-result-footer">
          <div className="notebook-result-footer-row">
            {message.reasoning && (
              <button type="button" className="query-explanation-toggle" aria-expanded={showReason} aria-controls={reasonId} onClick={() => setShowReason(value => !value)}>
                <ChevronRight size={16} aria-hidden="true" />Why this query
              </button>
            )}
            <div className="result-meta">
              {executionMs != null && <span>{executionMs.toLocaleString()} ms</span>}
              <ConfidenceBadge score={message.confidence_score} label={message.confidence_label} />
            </div>
          </div>
          {message.reasoning && (
            <div className="query-explanation" id={reasonId} hidden={!showReason}>
              {showReason && <ReplyMarkdown>{message.reasoning}</ReplyMarkdown>}
            </div>
          )}
        </footer>
      )}
    </article>
  );
}
