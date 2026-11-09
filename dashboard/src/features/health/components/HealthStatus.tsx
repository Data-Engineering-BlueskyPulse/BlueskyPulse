import { useEffect, useState } from 'react';
import { getHealth } from '../api/health';

export function HealthStatus() {
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>(
    'loading',
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    getHealth(controller.signal).then(
      () => {
        if (active) setStatus('success');
      },
      () => {
        if (active) setStatus('error');
      },
    );
    return () => {
      active = false;
      controller.abort();
    };
  }, [attempt]);

  return (
    <section className="connection" aria-labelledby="connection-title">
      <div>
        <h2 id="connection-title">Application connection</h2>
        <p>
          Service connectivity status; this does not indicate collected data
          availability.
        </p>
      </div>
      <div className="connection-result flex items-center gap-[12px] shrink-0">
        <span className={`status status-${status}`} role="status">
          <span className="status-dot" aria-hidden="true" />
          {status === 'loading'
            ? 'Connecting'
            : status === 'success'
              ? 'Connected'
              : 'Disconnected'}
        </span>
        {status === 'error' && (
          <button
            type="button"
            className="button"
            onClick={() => {
              setStatus('loading');
              setAttempt((value) => value + 1);
            }}
          >
            Try again
          </button>
        )}
      </div>
    </section>
  );
}
