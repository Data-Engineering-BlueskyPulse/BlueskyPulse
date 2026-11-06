import { useState, type FormEvent } from 'react';
import { useAuth } from '../../auth/hooks/auth-context';
import { FormFeedback } from '../../../components/shared/FormFeedback';
export function WorkspaceSettingsPage() {
  const auth = useAuth(); const [busy, setBusy] = useState(false); const [error, setError] = useState<unknown>();
  if (auth.state.status !== 'authenticated' || !auth.state.workspace) return <p role="alert">Bạn không có quyền xem cài đặt workspace.</p>;
  const workspace = auth.state.workspace;
  const editable = workspace.effective_permissions.includes('workspace.update');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return; const data = new FormData(event.currentTarget); setBusy(true); setError(undefined);
    try { await auth.update(String(data.get('name')), String(data.get('description'))); } catch (e) { setError(e); } finally { setBusy(false); }
  }
  return <section className="settings-card"><h1>Cài đặt workspace</h1><p>Vai trò của bạn: <strong>{workspace.role === 'ADMIN' ? 'Admin' : 'User'}</strong></p><p>Chưa kết nối nguồn dữ liệu</p>
    <form onSubmit={submit}><fieldset disabled={busy}><label>Tên workspace<input name="name" defaultValue={workspace.name} required maxLength={100} readOnly={!editable} aria-describedby="error-name" /></label>
      <label htmlFor="workspace-description">Mô tả</label><textarea id="workspace-description" name="description" defaultValue={workspace.description} maxLength={500} readOnly={!editable} rows={4} aria-describedby="error-description" /><FormFeedback error={error} />
      {editable ? <button className="button primary">{busy ? 'Đang lưu…' : 'Lưu thay đổi'}</button> : <p>Bạn có quyền xem. Liên hệ Admin để cập nhật workspace.</p>}
    </fieldset></form></section>;
}
