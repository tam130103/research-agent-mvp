import React, { useEffect, useRef } from 'react';
import { SSEEventItem, StreamStatus } from '../types';

interface EventLogProps {
  events: SSEEventItem[];
  status: StreamStatus;
}

export const EventLog: React.FC<EventLogProps> = ({ events, status }) => {
  const terminalEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    terminalEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [events]);

  const renderEventDetails = (ev: SSEEventItem) => {
    const { event, data } = ev;
    switch (event) {
      case 'open':
        return (
          <span className="log-detail">
            Started query_id=<code className="code-highlight">{data?.query_id || 'unknown'}</code> user={data?.userId} query="{data?.query}"
          </span>
        );
      case 'router-update':
        return (
          <span className="log-detail">
            intent=<span className="tag-intent">{data?.intent || 'analysis'}</span> rewrittenQuery="<span className="text-secondary">{data?.rewrittenQuery}</span>" (elapsed: {data?.elapsedMs ?? 0}ms)
          </span>
        );
      case 'retrieval-update':
        return (
          <span className="log-detail">
            retrievedChunks=<strong className="text-accent">{data?.chunksCount ?? 0}</strong> evidenceCount=<strong className="text-accent">{data?.evidenceCount ?? 0}</strong> (elapsed: {data?.elapsedMs ?? 0}ms)
          </span>
        );
      case 'analyst-update':
        return (
          <span className="log-detail">
            signal={data?.signal ? <span className={`severity-tag severity-${data.signal.severity || 'low'}`}>{data.signal.severity?.toUpperCase()}</span> : 'none'} reportTitle="{data?.report?.title || 'Report generated'}" (elapsed: {data?.elapsedMs ?? 0}ms)
          </span>
        );
      case 'persist-update':
        return (
          <span className="log-detail">
            database={data?.persisted ? (
              <strong className="text-accent">persisted (Postgres)</strong>
            ) : data?.dbStatus === 'partial' ? (
              <span className="text-warn">partial persistence (failed: {data?.failedArtifacts?.join(', ') || 'unknown'})</span>
            ) : (
              <span className="text-muted">degraded/unconfigured ({data?.dbStatus})</span>
            )} (elapsed: {data?.elapsedMs ?? 0}ms)
          </span>
        );
      case 'close':
        return (
          <span className="log-detail">
            Stream completed successfully in <strong>{data?.totalMs ?? 0}ms</strong> (Router: {data?.sawRouter ? '✓' : '✗'}, Retrieval: {data?.sawRetrieval ? '✓' : '✗'}, Analyst: {data?.sawAnalyst ? '✓' : '✗'}, Persist: {data?.sawPersist ? '✓' : '✗'})
          </span>
        );
      case 'error':
        return (
          <span className="log-detail text-error">
            {data?.message || JSON.stringify(data)}
          </span>
        );
      default:
        return (
          <span className="log-detail">
            {typeof data === 'object' ? JSON.stringify(data) : String(data)}
          </span>
        );
    }
  };

  const getEventBadgeClass = (eventName: string) => {
    switch (eventName) {
      case 'open': return 'badge-open';
      case 'router-update': return 'badge-router';
      case 'retrieval-update': return 'badge-retrieval';
      case 'analyst-update': return 'badge-analyst';
      case 'persist-update': return 'badge-router';
      case 'close': return 'badge-close';
      case 'error': return 'badge-error';
      default: return 'badge-default';
    }
  };

  const formatEventLabel = (eventName: string) => {
    switch (eventName) {
      case 'open': return '[OPEN]';
      case 'router-update': return '[ROUTER]';
      case 'retrieval-update': return '[RETRIEVAL]';
      case 'analyst-update': return '[ANALYST]';
      case 'persist-update': return '[PERSIST]';
      case 'close': return '[CLOSE]';
      case 'error': return '[ERROR]';
      default: return `[${eventName.toUpperCase()}]`;
    }
  };

  return (
    <div className="card log-card">
      <div className="card-header">
        <div className="header-title">
          <span className="icon">⚡</span>
          <h2>Realtime SSE Event Stream</h2>
        </div>
        <div className="header-meta">
          <span className="event-count">{events.length} event{events.length === 1 ? '' : 's'}</span>
          {status === 'streaming' && <span className="live-dot" title="Live stream connected"></span>}
        </div>
      </div>

      <div className="terminal-container">
        {events.length === 0 ? (
          <div className="terminal-empty">
            <p>No stream events yet. Click <strong>"Run Intelligence Query"</strong> to begin streaming from LangGraph agent.</p>
          </div>
        ) : (
          <div className="terminal-body">
            {events.map((ev) => (
              <div key={ev.id} className={`log-line log-type-${ev.event}`}>
                <span className="log-time">{new Date(ev.at).toLocaleTimeString()}</span>
                <span className="log-elapsed">+{ev.elapsedMs}ms</span>
                <span className={`log-badge ${getEventBadgeClass(ev.event)}`}>
                  {formatEventLabel(ev.event)}
                </span>
                {renderEventDetails(ev)}
              </div>
            ))}
            <div ref={terminalEndRef} />
          </div>
        )}
      </div>
    </div>
  );
};
