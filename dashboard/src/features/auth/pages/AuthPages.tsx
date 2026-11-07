import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../hooks/auth-context';
import { FormFeedback } from '../../../components/shared/FormFeedback';
export function AuthPage({ registration = false }: { registration?: boolean }) {
  const auth = useAuth(); const navigate = useNavigate(); const location = useLocation();
  const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return; const form = new FormData(event.currentTarget);
    setBusy(true); setError(undefined);
    try {
      const credentials = { email: String(form.get('email')), password: String(form.get('password')) };
      if (registration) { await auth.register({ ...credentials, display_name: String(form.get('display_name')) }); navigate('/login', { replace: true, state: { registered: true } }); }
      else await auth.login(credentials);
    } catch (e) { setError(e); } finally { setBusy(false); }
  }
  return <main className="auth-layout"><section className="auth-intro"><Link className="brand" to="/"><span className="brand-symbol" aria-hidden="true">⌁</span>BlueskyPulse</Link><h1>Theo dõi thảo luận<br />trên Bluesky, có<br />bài làm căn cứ.</h1><p>Chọn chủ đề bạn quan tâm. Khám phá các bài mới theo thời gian và mở những bài phía sau mỗi con số.</p><span>Bản phát triển nội bộ</span></section>
    <section className="auth-card"><nav className="auth-tabs" aria-label="Tài khoản"><Link to="/register" aria-current={registration ? 'page' : undefined}>Tạo tài khoản</Link><Link to="/login" aria-current={!registration ? 'page' : undefined}>Đăng nhập</Link></nav><h2>{registration ? 'Tạo tài khoản' : 'Đăng nhập'}</h2><p>{registration ? 'Bắt đầu với một workspace dành riêng cho bạn.' : 'Tiếp tục vào không gian làm việc của bạn.'}</p>
      {!registration && location.state?.registered && <p role="status" className="notice">Đã tạo tài khoản. Anh/chị có thể đăng nhập.</p>}
      <form onSubmit={submit} aria-busy={busy}><fieldset disabled={busy}>
        {registration && <label>Tên hiển thị<input name="display_name" autoComplete="name" required maxLength={80} aria-describedby="error-display_name" /></label>}
        <label>Email<input name="email" type="email" autoComplete="username" required maxLength={254} aria-describedby="error-email" /></label>
        <label>Mật khẩu<input name="password" type="password" autoComplete={registration ? 'new-password' : 'current-password'} required aria-describedby={registration ? 'password-help error-password' : 'error-password'} /></label>
        {registration && <small id="password-help">Từ 12 đến 128 ký tự. Có thể dùng khoảng trắng và Unicode.</small>}
        <FormFeedback error={error} /><button className="button primary" type="submit">{busy ? 'Đang xử lý…' : registration ? 'Tạo tài khoản' : 'Đăng nhập'}</button>
      </fieldset></form>
      <p>{registration ? 'Đã có tài khoản? ' : 'Chưa có tài khoản? '}<Link to={registration ? '/login' : '/register'}>{registration ? 'Đăng nhập' : 'Đăng ký'}</Link></p>
    </section></main>;
}
