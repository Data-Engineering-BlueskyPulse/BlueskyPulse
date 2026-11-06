import { useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import { FormFeedback } from '../../../components/shared/FormFeedback';
export function CreateWorkspacePage() {
  const auth = useAuth(); const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return; const name = String(new FormData(event.currentTarget).get('name')); setBusy(true); setError(undefined);
    try { await auth.create(name); } catch (e) { setError(e); } finally { setBusy(false); }
  }
  return <main className="session-screen"><section className="auth-card"><span className="availability">BƯỚC ĐẦU TIÊN</span><h1>Tạo workspace</h1><p>Mỗi tài khoản có một không gian làm việc. Bạn là Admin của workspace này.</p>
    <form onSubmit={submit}><fieldset disabled={busy}><label>Tên workspace<input name="name" required maxLength={100} aria-describedby="error-name" /></label><FormFeedback error={error} /><button className="button primary">{busy ? 'Đang tạo…' : 'Tạo workspace'}</button></fieldset></form>
    <p className="empty-note">Nguồn dữ liệu sẽ được kết nối ở giai đoạn tiếp theo.</p><button type="button" className="button" disabled={busy} onClick={() => { setBusy(true); void auth.logout().catch(setError).finally(() => setBusy(false)); }}>Đăng xuất</button>
  </section></main>;
}
