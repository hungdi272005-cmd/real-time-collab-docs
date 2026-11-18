import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import ThemeToggle from '../../components/ThemeToggle';
import '../Dashboard/Dashboard.css';
import './Editor.css';

export default function EditorShell({ workspaceId, workspaceName, children }) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const initial = user?.name?.charAt(0).toUpperCase() || 'U';
  const userId = user?.id || user?._id || 'Không có ID';
  return (
    <div className="dashboard-layout sync-editor-layout">
      <div className="dashboard-main">
        <header className="dashboard-topbar sync-editor-topbar">
          <div className="sync-editor-breadcrumb">
            <button onClick={() => navigate(`/workspaces/${workspaceId}`)}>
              {workspaceName || 'Workspace'}
            </button>
            <span>/</span>
            <span>Tài liệu</span>
          </div>
          <ThemeToggle />
          <details className="sync-editor-user">
            <summary>
              <span className="user-avatar-circle">{initial}</span>
              <span>{user?.name}</span>
              <span aria-hidden="true">▾</span>
            </summary>
            <div>
              <div className="sync-editor-user-details">
                <strong>{user?.name}</strong>
                <span>{user?.email}</span>
                <div className="sync-editor-user-id">
                  <span>User ID</span>
                  <code>{userId}</code>
                </div>
              </div>
              <button onClick={() => navigate('/account/password')}>
                Đổi mật khẩu
              </button>
              <button
                onClick={() => {
                  logout();
                  navigate('/login');
                }}
              >
                Đăng xuất
              </button>
            </div>
          </details>
        </header>
        <main className="sync-editor-content">{children}</main>
      </div>
    </div>
  );
}
