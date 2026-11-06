import { useEffect, useState } from 'react';
import { getHealth } from '../api/health';

export function HealthStatus() {
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    getHealth(controller.signal).then(
      () => { if (active) setStatus('success'); },
      () => { if (active) setStatus('error'); },
    );
    return () => { active = false; controller.abort(); };
  }, [attempt]);

  return <section className="connection" aria-labelledby="connection-title">
    <div>
      <h2 id="connection-title">Kết nối ứng dụng</h2>
      <p>Trạng thái kết nối dịch vụ, chưa phản ánh dữ liệu thu thập.</p>
    </div>
    <div className="connection-result">
      <span className={`status status-${status}`} role="status">
        <span className="status-dot" aria-hidden="true" />
        {status === 'loading' ? 'Đang kết nối' : status === 'success' ? 'Đã kết nối' : 'Không kết nối'}
      </span>
      {status === 'error' && <button type="button" className="button" onClick={() => {
        setStatus('loading');
        setAttempt(value => value + 1);
      }}>Thử lại</button>}
    </div>
  </section>;
}

