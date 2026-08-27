import React, { useState } from 'react';
import { StreamStatus } from '../types';

interface QueryInputProps {
  onRun: (query: string) => Promise<void>;
  onStop: () => void;
  status: StreamStatus;
}

const SAMPLE_QUERIES = [
  'Railway secures $100 million to challenge AWS with AI-native cloud infrastructure',
  'Investment in conversational voice intelligence reached over $2.5 billion in 2024',
  'Global AI semiconductor investment and supply chain trends 2026',
];

export const QueryInput: React.FC<QueryInputProps> = ({ onRun, onStop, status }) => {
  const [query, setQuery] = useState<string>('Railway secures $100 million to challenge AWS with AI-native cloud infrastructure');
  const [validationError, setValidationError] = useState<string | null>(null);

  const isBusy = status === 'authorizing' || status === 'streaming';
  const remaining = 2000 - query.length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setValidationError('Please enter a research query.');
      return;
    }
    if (trimmed.length > 2000) {
      setValidationError('Query exceeds maximum allowed length (2000 chars).');
      return;
    }
    setValidationError(null);
    await onRun(trimmed);
  };

  return (
    <div className="card query-card">
      <div className="card-header">
        <div className="header-title">
          <span className="icon">🔍</span>
          <h2>Research Intelligence Query</h2>
        </div>
        <span className={`status-badge status-${status}`}>
          {status.toUpperCase()}
        </span>
      </div>

      <form onSubmit={handleSubmit} className="query-form">
        <div className="textarea-container">
          <textarea
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (validationError) setValidationError(null);
            }}
            placeholder="Enter research topic, news statement, or market hypothesis (1-2000 chars)..."
            disabled={isBusy}
            rows={3}
            maxLength={2000}
            className={validationError ? 'input-error' : ''}
          />
          <div className="char-count">
            <span className={remaining < 100 ? 'text-warn' : ''}>{remaining} chars remaining</span>
          </div>
        </div>

        {validationError && (
          <div className="error-banner">
            ⚠️ {validationError}
          </div>
        )}

        <div className="sample-queries">
          <span className="sample-label">Sample queries:</span>
          <div className="sample-chips">
            {SAMPLE_QUERIES.map((sample, idx) => (
              <button
                key={idx}
                type="button"
                className="sample-chip"
                disabled={isBusy}
                onClick={() => {
                  setQuery(sample);
                  if (validationError) setValidationError(null);
                }}
              >
                {sample.slice(0, 48)}...
              </button>
            ))}
          </div>
        </div>

        <div className="form-actions">
          {isBusy ? (
            <button
              type="button"
              className="btn btn-danger"
              onClick={onStop}
            >
              ⏹ Stop Stream
            </button>
          ) : (
            <button
              type="submit"
              className="btn btn-primary"
              disabled={query.trim().length === 0}
            >
              🚀 Run Intelligence Query
            </button>
          )}
        </div>
      </form>
    </div>
  );
};
