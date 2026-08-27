import React, { useState, useRef, useEffect } from 'react';
import { QueryInput } from './components/QueryInput';
import { EventLog } from './components/EventLog';
import { ReportView } from './components/ReportView';
import { API_URL, AGENT_URL } from './env';
import { SSEEventItem, ReportData, SignalData, StreamStatus, TokenResponse } from './types';

export const App: React.FC = () => {
  const [status, setStatus] = useState<StreamStatus>('idle');
  const [events, setEvents] = useState<SSEEventItem[]>([]);
  const [report, setReport] = useState<ReportData | null>(null);
  const [signal, setSignal] = useState<SignalData | null>(null);
  const [activeSession, setActiveSession] = useState<{ queryId?: string; sessionId?: string; query?: string }>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const eventSourceRef = useRef<EventSource | null>(null);
  const startTimeRef = useRef<number | null>(null);

  const stopStream = () => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    if (status === 'streaming' || status === 'authorizing') {
      setStatus('idle');
    }
  };

  useEffect(() => {
    return () => {
      stopStream();
    };
  }, []);

  const handleRunQuery = async (query: string) => {
    stopStream();
    setEvents([]);
    setReport(null);
    setSignal(null);
    setErrorMessage(null);
    setStatus('authorizing');

    const startTime = Date.now();
    startTimeRef.current = startTime;

    // Helper to push events safely
    const pushEvent = (eventName: string, data: any) => {
      const at = Date.now();
      const elapsedMs = at - (startTimeRef.current ?? at);
      setEvents((prev) => [
        ...prev,
        {
          id: `${eventName}-${at}-${Math.random().toString(36).slice(2, 7)}`,
          event: eventName,
          data,
          at,
          elapsedMs,
        },
      ]);
    };

    let tokenData: TokenResponse;
    try {
      // Step 1: Handshake Token from API Worker
      const tokenRes = await fetch(`${API_URL}/auth/stream-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: 'web-dashboard-user',
          query,
        }),
      });

      if (!tokenRes.ok) {
        const errBody = await tokenRes.text();
        throw new Error(`Token handshake failed [${tokenRes.status}]: ${errBody}`);
      }

      tokenData = await tokenRes.json();
      setActiveSession({
        queryId: tokenData.query_id,
        sessionId: tokenData.session_id,
        query,
      });
    } catch (err: any) {
      const msg = err?.message || 'Failed to authorize stream token';
      setErrorMessage(msg);
      setStatus('error');
      pushEvent('error', { message: msg });
      return;
    }

    // Step 2: Open SSE stream to Agent Node service
    setStatus('streaming');
    const streamUrl = `${AGENT_URL}/sse/stream?token=${encodeURIComponent(tokenData.token)}`;
    const es = new EventSource(streamUrl);
    eventSourceRef.current = es;

    es.addEventListener('open', (e: MessageEvent) => {
      try {
        const d = JSON.parse(e.data);
        pushEvent('open', d);
      } catch {
        pushEvent('open', e.data);
      }
    });

    es.addEventListener('router-update', (e: MessageEvent) => {
      try {
        const d = JSON.parse(e.data);
        pushEvent('router-update', d);
      } catch {
        pushEvent('router-update', e.data);
      }
    });

    es.addEventListener('retrieval-update', (e: MessageEvent) => {
      try {
        const d = JSON.parse(e.data);
        pushEvent('retrieval-update', d);
      } catch {
        pushEvent('retrieval-update', e.data);
      }
    });

    es.addEventListener('analyst-update', (e: MessageEvent) => {
      try {
        const d = JSON.parse(e.data);
        pushEvent('analyst-update', d);
        if (d.report) setReport(d.report);
        if (d.signal) setSignal(d.signal);
      } catch {
        pushEvent('analyst-update', e.data);
      }
    });

    es.addEventListener('persist-update', (e: MessageEvent) => {
      try {
        const d = JSON.parse(e.data);
        pushEvent('persist-update', d);
      } catch {
        pushEvent('persist-update', e.data);
      }
    });

    es.addEventListener('close', (e: MessageEvent) => {
      try {
        const d = JSON.parse(e.data);
        pushEvent('close', d);
      } catch {
        pushEvent('close', e.data);
      }
      es.close();
      eventSourceRef.current = null;
      setStatus('completed');
    });

    es.addEventListener('error', (e: any) => {
      // EventSource fires error on stream termination or disconnect
      const errDetail = e?.data || 'Stream connection closed or interrupted';
      if (status !== 'completed') {
        pushEvent('error', { message: errDetail });
        setStatus('error');
      }
      es.close();
      eventSourceRef.current = null;
    });
  };

  return (
    <div className="app-container">
      {/* Header */}
      <header className="app-header">
        <div className="brand-section">
          <div className="brand-badge">⚡ MVP Day 12</div>
          <h1 className="brand-title">Research Intelligence Dashboard</h1>
          <p className="brand-subtitle">
            Autonomous Graph Streaming • Multi-Node SSE • Realtime Market Signals
          </p>
        </div>

        <div className="system-status">
          <div className="status-item">
            <span className="status-label">API Gateway</span>
            <code className="status-val">{API_URL}</code>
          </div>
          <div className="status-item">
            <span className="status-label">Agent SSE</span>
            <code className="status-val">{AGENT_URL}</code>
          </div>
        </div>
      </header>

      {/* Main Content Grid */}
      <main className="dashboard-grid">
        <div className="grid-column left-column">
          <QueryInput
            onRun={handleRunQuery}
            onStop={stopStream}
            status={status}
          />
          <EventLog
            events={events}
            status={status}
          />
        </div>

        <div className="grid-column right-column">
          {errorMessage && (
            <div className="alert-box alert-error">
              <strong>Connection Error:</strong> {errorMessage}
            </div>
          )}
          <ReportView
            report={report}
            signal={signal}
            status={status}
          />
        </div>
      </main>

      {/* Footer */}
      <footer className="app-footer">
        <div className="footer-content">
          <span>Active Session: <code>{activeSession.queryId || 'None'}</code></span>
          <span>Status: <strong>{status}</strong></span>
        </div>
      </footer>
    </div>
  );
};
