import { useState } from 'react';
import { workspaceApi } from '../../api/workspaceApi';
import WorkspaceDialog from './WorkspaceDialog';
import './WorkspaceManagement.css';

// Cùng quy tắc với backend (workspaceMemberService.js).
const isValidEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

const roles = {
  owner: 'Chủ nhóm',
  editor: 'Biên tập viên',
  viewer: 'Người xem',
};

export default function WorkspaceMembers({
  workspaceId,
  role,
  members,
  onMembersChange,
  loading,
  loadError,
  onRetry,
}) {
  const [email, setEmail] = useState('');
  const [action, setAction] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const canInvite = ['owner', 'editor'].includes(role);
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (action.type === 'invite' && !isValidEmail(email)) {
      setError('Email không hợp lệ.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (action.type === 'invite') {
        const { data } = await workspaceApi.inviteMember(
          workspaceId,
          email.trim()
        );
        onMembersChange((items) => [
          ...items.filter((item) => item.userId !== data.member.userId),
          data.member,
        ]);
        setNotice(data.message);
        setEmail('');
      } else if (action.type === 'role') {
        const { data } = await workspaceApi.updateMemberRole(
          workspaceId,
          action.member.userId,
          action.role
        );
        onMembersChange((items) =>
          items.map((item) =>
            item.userId === data.member.userId ? data.member : item
          )
        );
        setNotice('Đã cập nhật vai trò thành viên.');
      } else {
        await workspaceApi.removeMember(workspaceId, action.member.userId);
        onMembersChange((items) =>
          items.filter((item) => item.userId !== action.member.userId)
        );
        setNotice('Đã xóa thành viên khỏi workspace.');
      }
      setAction(null);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Không thể thực hiện thao tác. Vui lòng thử lại.'
      );
    } finally {
      setBusy(false);
    }
  };
  const startAction = (next) => {
    setError('');
    setNotice('');
    setAction(next);
  };
  return (
    <section className="wm-section">
      <div className="wm-heading">
        <div>
          <h2>
            Thành viên{!loading && !loadError ? ` (${members.length})` : ''}
          </h2>
          <p>Quản lý người tham gia và quyền truy cập workspace.</p>
        </div>
        <div className="wm-actions">
          <button
            className="wm-button"
            disabled={loading || busy}
            onClick={onRetry}
          >
            Làm mới
          </button>
          {canInvite && (
            <button
              className="wm-button wm-primary"
              disabled={loading || busy || Boolean(loadError)}
              onClick={() => startAction({ type: 'invite' })}
            >
              + Mời thành viên
            </button>
          )}
        </div>
      </div>
      {notice && (
        <p role="status" className="wm-success">
          {notice}
        </p>
      )}
      {loading ? (
        <p role="status">Đang tải thành viên...</p>
      ) : loadError ? (
        <div role="alert">
          <p className="wm-error">{loadError}</p>
          <button className="wm-button" onClick={onRetry}>
            Thử lại
          </button>
        </div>
      ) : members.length === 0 ? (
        <p>Chưa có thành viên nào.</p>
      ) : (
        <div className="wm-list">
          {members.map((member) => (
            <div className="wm-row" key={member.userId}>
              <div className="wm-avatar" aria-hidden="true">
                {(member.name || '?').charAt(0).toUpperCase()}
              </div>
              <div className="wm-person">
                <strong>{member.name || 'Tài khoản không có tên'}</strong>
                <span>{member.email}</span>
              </div>
              <span className={`wm-badge wm-role-${member.role}`}>
                {roles[member.role] || member.role}
              </span>
              {role === 'owner' && member.role !== 'owner' && (
                <div className="wm-actions">
                  <button
                    className="wm-button"
                    onClick={() =>
                      startAction({ type: 'role', member, role: member.role })
                    }
                    aria-label={`Đổi vai trò của ${member.name}`}
                  >
                    Đổi vai trò
                  </button>
                  <button
                    className="wm-button wm-danger"
                    onClick={() => startAction({ type: 'remove', member })}
                    aria-label={`Xóa ${member.name} khỏi workspace`}
                  >
                    Xóa
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {action && (
        <WorkspaceDialog
          title={
            action.type === 'invite'
              ? 'Mời thành viên'
              : action.type === 'role'
                ? 'Đổi vai trò'
                : 'Xóa thành viên'
          }
          busy={busy}
          onClose={() => setAction(null)}
        >
          <form className="wm-form" onSubmit={submit}>
            {action.type === 'invite' ? (
              <>
                <p>
                  Mời tài khoản đã đăng ký bằng email. Thành viên mới có vai trò
                  Người xem.
                </p>
                <label>
                  Email
                  <input
                    autoFocus
                    type="email"
                    autoComplete="off"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    disabled={busy}
                    placeholder="ten@example.com"
                  />
                </label>
              </>
            ) : action.type === 'role' ? (
              <>
                <p>Vai trò của {action.member.name || action.member.email}</p>
                <label>
                  Vai trò
                  <select
                    value={action.role}
                    onChange={(event) =>
                      setAction({ ...action, role: event.target.value })
                    }
                    disabled={busy}
                  >
                    <option value="viewer">Người xem</option>
                    <option value="editor">Biên tập viên</option>
                  </select>
                </label>
              </>
            ) : (
              <p>
                Xóa {action.member.name || action.member.email} khỏi workspace?
                Người này sẽ mất quyền truy cập workspace.
              </p>
            )}
            {error && (
              <p role="alert" className="wm-error">
                {error}
              </p>
            )}
            <button
              className={`wm-button ${action.type === 'remove' ? 'wm-danger' : 'wm-primary'}`}
              disabled={
                busy ||
                (action.type === 'invite' && !email.trim()) ||
                (action.type === 'role' && action.role === action.member.role)
              }
            >
              {busy
                ? 'Đang xử lý...'
                : action.type === 'invite'
                  ? 'Thêm thành viên'
                  : action.type === 'role'
                    ? 'Lưu vai trò'
                    : 'Xác nhận xóa'}
            </button>
          </form>
        </WorkspaceDialog>
      )}
    </section>
  );
}
