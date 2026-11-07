import { Br1Page } from '../../features/br1/pages/Br1Page';
import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { HealthStatus } from '../../features/health/components/HealthStatus';
import { useAuth } from '../../features/auth/hooks/auth-context';
import { WorkspaceSettingsPage } from '../../features/workspace/pages/WorkspaceSettingsPage';
import { FormFeedback } from '../../components/shared/FormFeedback';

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

export default function AppShell() {
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const auth = useAuth();
  const [logoutError, setLogoutError] = useState<unknown>();
  const [loggingOut, setLoggingOut] = useState(false);
  if (auth.state.status !== 'authenticated') return null;
  const { session, workspace } = auth.state;
  const permissions = session.workspace?.effective_permissions ?? [];
  const allowed = (path: string) => path === '/manage' ? ['topics.read', 'hashtags.read', 'watchlists.read'].some(p => permissions.includes(p)) : permissions.includes('analytics.read');
  const settings = location.pathname === '/workspace/settings';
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
        {pages.filter(item => allowed(item.path)).map(item => <NavLink key={item.path} to={item.path} end onClick={() => setMenuOpen(false)}>
          <span className="nav-mark" aria-hidden="true">{item.mark}</span>
          <span>{item.label}</span>{item.br && <small>{item.br}</small>}
        </NavLink>)}
        {permissions.includes('workspace.read') && <NavLink to="/workspace/settings" onClick={() => setMenuOpen(false)}>Cài đặt workspace</NavLink>}
      </nav>
      <div className="sidebar-note"><span className="sidebar-dot" />Bản phát triển nội bộ</div>
    </aside>
    <div className="workspace">
      <header className="topbar"><span>{workspace?.name ?? 'Workspace'}</span><div className="account-actions"><span>{session.workspace?.role === 'ADMIN' ? 'Admin' : 'User'}</span><button className="button" disabled={loggingOut} onClick={() => { setLoggingOut(true); setLogoutError(undefined); void auth.logout().catch(setLogoutError).finally(() => setLoggingOut(false)); }}>{loggingOut ? 'Đang thoát…' : 'Đăng xuất'}</button></div></header>
      <main id="main-content" tabIndex={-1}>
        <FormFeedback error={logoutError} />
        <p className="pending-banner">Chưa kết nối nguồn dữ liệu</p>
        {settings ? <WorkspaceSettingsPage /> : location.pathname === '/topics' && allowed('/topics') ? <Br1Page /> : page && !allowed(page.path) ? <section className="empty-state"><h1>Không có quyền truy cập</h1><p>Liên hệ Admin của workspace để được hỗ trợ.</p></section> : <>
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
        </>}
        <HealthStatus />
        <footer className="page-footer">BlueskyPulse<span>Phân tích hoạt động trên Bluesky</span></footer>
      </main>
    </div>
  </div>;
}
