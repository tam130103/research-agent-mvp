import React from 'react';
import { ReportData, SignalData, StreamStatus } from '../types';

interface ReportViewProps {
  report: ReportData | null;
  signal: SignalData | null;
  status: StreamStatus;
}

export const ReportView: React.FC<ReportViewProps> = ({ report, signal, status }) => {
  if (!report && !signal) {
    return (
      <div className="card report-card empty-report-card">
        <div className="card-header">
          <div className="header-title">
            <span className="icon">📊</span>
            <h2>Intelligence Report & Market Signals</h2>
          </div>
        </div>
        <div className="report-empty-state">
          {status === 'streaming' || status === 'authorizing' ? (
            <div className="streaming-indicator">
              <div className="spinner"></div>
              <p>Analyst node is synthesizing research report and evaluating market signals...</p>
            </div>
          ) : (
            <p className="text-muted">
              Report and detected signals will appear here once the <code>analyst</code> node completes.
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="card report-card">
      <div className="card-header">
        <div className="header-title">
          <span className="icon">📊</span>
          <h2>Intelligence Report & Signals</h2>
        </div>
        {report?.generatedAt && (
          <span className="timestamp-badge">
            {new Date(report.generatedAt).toLocaleString()}
          </span>
        )}
      </div>

      <div className="report-content">
        {/* Signal Section (if detected) */}
        {signal && (
          <div className="signal-box">
            <div className="signal-header">
              <div className="signal-title-wrap">
                <span className="signal-icon">🚨</span>
                <span className="signal-title">{signal.title}</span>
              </div>
              <div className="signal-meta">
                <span className={`severity-pill severity-${signal.severity.toLowerCase()}`}>
                  {signal.severity.toUpperCase()} SEVERITY
                </span>
                {signal.score !== undefined && (
                  <span className="confidence-pill">
                    Confidence: {(signal.score * 100).toFixed(1)}%
                  </span>
                )}
              </div>
            </div>
            {signal.category && (
              <div className="signal-category">
                Category: <strong>{signal.category}</strong>
              </div>
            )}
            <p className="signal-summary">{signal.summary}</p>
          </div>
        )}

        {/* Report Section */}
        {report && (
          <div className="report-body">
            <h3 className="report-title">{report.title}</h3>
            
            {report.topics && report.topics.length > 0 && (
              <div className="topics-list">
                {report.topics.map((topic, i) => (
                  <span key={i} className="topic-chip">
                    #{topic}
                  </span>
                ))}
              </div>
            )}

            <div className="summary-section">
              <h4>Executive Summary</h4>
              <p className="report-summary">{report.summary}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
