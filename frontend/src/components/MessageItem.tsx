import React, { useState } from 'react';
import { User as UserIcon, Bot, Code, Copy, Check, ChevronDown, ChevronUp } from 'lucide-react';
import type { Message, QueryResultPayload } from '../types';
import { ConfidenceBadge } from './ConfidenceBadge';
import { QueryResultTable } from './QueryResultTable';
import { ChartRenderer } from './ChartRenderer';
import { useTypewriter } from '../hooks/useTypewriter';

interface MessageItemProps {
  message: Message;
  resultPayload?: QueryResultPayload | null;
  streaming?: boolean; // real token stream in progress — show text as it grows + caret
  typewriter?: boolean; // fake typewriter effect (used when no real token stream)
}

export const MessageItem: React.FC<MessageItemProps> = ({ message, resultPayload, streaming, typewriter }) => {
  const isUser = message.role === 'user';
  const [copied, setCopied] = useState(false);
  const [showSql, setShowSql] = useState(true);
  const [showReasoning, setShowReasoning] = useState(false);
  const typedContent = useTypewriter(typewriter ? message.content : '', 12);
  const displayContent = streaming ? message.content : (typewriter ? typedContent : message.content);
  const showCaret = streaming || (typewriter && typedContent.length < message.content.length);

  const copySql = () => {
    if (message.sql_generated) {
      navigator.clipboard.writeText(message.sql_generated);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  if (isUser) {
    return (
      <div className="flex items-start space-x-3 justify-end mb-6">
        <div className="max-w-2xl px-5 py-3.5 rounded-md bg-[#d6b77b] text-[#242116] text-sm font-medium">
          {message.content}
        </div>
        <div className="w-9 h-9 rounded-md bg-[#292a25] border border-[#494b40] flex items-center justify-center text-[#d7c59e] shrink-0">
          <UserIcon className="w-5 h-5" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start space-x-3 mb-8">
      <div className="w-9 h-9 rounded-md bg-[#d6b77b] flex items-center justify-center text-[#242116] shrink-0">
        <Bot className="w-5 h-5" />
      </div>

      <div className="flex-1 min-w-0 max-w-3xl space-y-4">
        {message.confidence_score !== undefined && message.confidence_score !== null && (
          <div>
            <ConfidenceBadge
              score={message.confidence_score}
              label={message.confidence_label}
            />
          </div>
        )}

        {message.reasoning && (
          <div className="rounded-md bg-[#20211e] border border-[#3c3e36] overflow-hidden">
            <button
              onClick={() => setShowReasoning(!showReasoning)}
              aria-expanded={showReasoning}
              className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-300 hover:text-amber-300 transition-colors"
            >
              <span className="flex items-center space-x-2">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                <span>Why this query</span>
              </span>
              {showReasoning ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            {showReasoning && (
              <p className="px-4 pb-4 text-xs text-slate-300 leading-relaxed">
                {message.reasoning}
              </p>
            )}
          </div>
        )}

        {message.sql_generated && (
          <div className="rounded-md bg-[#181916] border border-[#3c3e36] overflow-hidden">
            <div className="px-4 py-2.5 bg-[#24251f] border-b border-[#3c3e36] flex items-center justify-between">
              <button
                onClick={() => setShowSql(!showSql)}
                aria-expanded={showSql}
                className="flex items-center space-x-2 text-xs font-semibold text-slate-300 hover:text-[#e5cc98] transition-colors"
              >
                <Code className="w-4 h-4 text-[#d6b77b]" />
                <span>Generated SQL</span>
                {showSql ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              <button
                onClick={copySql}
                className="flex items-center space-x-1 text-[11px] text-slate-400 hover:text-slate-200 transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            {showSql && (
              <pre className="p-4 text-xs font-mono text-[#e4d5b1] overflow-x-auto bg-[#191a17] leading-relaxed">
                <code>{message.sql_generated}</code>
              </pre>
            )}
          </div>
        )}

        <div className="message-answer text-sm text-slate-200 leading-relaxed whitespace-pre-wrap break-words p-5 rounded-xl border">
          {displayContent}
          {showCaret && (
            <span className="typing-caret" />
          )}
        </div>

        {(message.chart_data || resultPayload?.chart_data) && (
          <ChartRenderer spec={message.chart_data || resultPayload?.chart_data} />
        )}

        {resultPayload && (message.sql_generated || (resultPayload.results?.length ?? 0) > 0 || (resultPayload.operation_type && resultPayload.operation_type !== 'read')) && (
          <QueryResultTable
            rows={resultPayload.results}
            rowCount={resultPayload.row_count}
            rowsAffected={resultPayload.rows_affected}
            operationType={resultPayload.operation_type}
            executionMs={resultPayload.execution_ms}
          />
        )}
      </div>
    </div>
  );
};
