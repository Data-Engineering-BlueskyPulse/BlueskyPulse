import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { getHealth } from './api/health';

const pages = [
  { path: '/', label: 'Tổng quan', mark: '◈', description: 'Theo dõi hoạt động trong không gian làm việc của bạn.' },
  { path: '/topics', label: 'Chủ đề & hashtag', mark: '↗', br: 'BR1', description: 'Theo dõi số bài mới theo chủ đề và hashtag.' },
  { path: '/watchlist', label: 'Watchlist', mark: '◎', br: 'BR2', description: 'Theo dõi bài mới nhắc đến những từ khóa bạn quan tâm.' },
  { path: '/posts', label: 'Bài nổi bật', mark: '☆', br: 'BR3', description: 'Khám phá các bài nhận tương tác trong khoảng thời gian đã chọn.' },
  { path: '/languages', label: 'Ngôn ngữ', mark: '⊕', br: 'BR4', description: 'So sánh hoạt động giữa các nhóm ngôn ngữ.' },
  { path: '/hours', label: 'Khung giờ hoạt động', mark: '▦', br: 'BR5', description: 'Tìm hiểu hoạt động theo thứ và giờ trong tuần.' },
  { path: '/authors', label: 'Tác giả theo chủ đề', mark: '♙', br: 'BR6', description: 'Khám phá các tác giả và tương tác nhận được theo chủ đề.' },
  { path: '/manage', label: 'Quản lý', mark: '⚙', description: 'Quản lý chủ đề, hashtag và watchlist của workspace.' },
];

function HealthStatus() {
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

export default function App() {
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const page = pages.find(item => item.path === location.pathname);

  return <div className="app-shell">
    <a className="skip-link" href="#main-content">Đến nội dung chính</a>
    <aside className="sidebar">
      <Link className="brand" to="/" onClick={() => setMenuOpen(false)}>
        <span className="brand-symbol" aria-hidden="true">⌁</span>BlueskyPulse
      </Link>
      <button type="button" className="menu-toggle" aria-expanded={menuOpen} aria-controls="main-nav"
        onClick={() => setMenuOpen(value => !value)}>{menuOpen ? 'Đóng menu' : 'Mở menu'}</button>
      <nav id="main-nav" className={menuOpen ? 'navigation is-open' : 'navigation'} aria-label="Điều hướng chính">
        {pages.map(item => <NavLink key={item.path} to={item.path} end onClick={() => setMenuOpen(false)}>
          <span className="nav-mark" aria-hidden="true">{item.mark}</span>
          <span>{item.label}</span>{item.br && <small>{item.br}</small>}
        </NavLink>)}
      </nav>
      <div className="sidebar-note"><span className="sidebar-dot" />Bản phát triển nội bộ</div>
    </aside>
    <div className="workspace">
      <header className="topbar"><span>Không gian phân tích</span><span className="development-badge">Đang xây dựng</span></header>
      <main id="main-content" tabIndex={-1}>
        <header className="page-heading">
          <div className="page-title"><h1>{page?.label ?? 'Không tìm thấy trang'}</h1>{page?.br && <span className="br-label">{page.br}</span>}</div>
          <p>{page?.description ?? 'Đường dẫn này không tồn tại trong ứng dụng.'}</p>
        </header>
        {page ? <section className="empty-state" aria-labelledby="empty-title">
          <div className="empty-symbol" aria-hidden="true">{page.mark}</div>
          <span className="availability">Chưa triển khai</span>
          <h2 id="empty-title">{page.path === '/' ? 'Không gian phân tích đang được chuẩn bị' : `${page.label} đang được chuẩn bị`}</h2>
          <p>Tính năng này sẽ được bổ sung trong các bước triển khai tiếp theo.</p>
          <p className="empty-note">Chưa có số liệu phân tích để hiển thị.</p>
        </section> : <section className="empty-state"><span className="empty-symbol" aria-hidden="true">?</span><h2>Trang không tồn tại</h2><p>Chọn một mục trong menu hoặc trở về trang Tổng quan.</p><Link className="button" to="/">Về Tổng quan</Link></section>}
        <HealthStatus />
        <footer className="page-footer">BlueskyPulse<span>Phân tích hoạt động trên Bluesky</span></footer>
      </main>
    </div>
  </div>;
}
