import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import '../Dashboard/Dashboard.css';
import './Editor.css';

const navigationItems = [
  { page: 'overview', icon: '📊', label: 'Tổng quan' },
  { page: 'workspaces', icon: '👥', label: 'Workspace' },
  { page: 'documents', icon: '📄', label: 'Tài liệu' },
  { page: 'activities', icon: '🕒', label: 'Hoạt động' },
];

export default function EditorShell({ workspaceId, workspaceName, children }) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const initial = user?.name?.charAt(0).toUpperCase() || 'U';
  const dashboard = (page) =>
    navigate('/dashboard', { state: { page, workspaceId } });
  return (
    <div className="dashboard-layout sync-editor-layout">
      <aside className="dashboard-sidebar">
        <div>
          <div className="sidebar-header">
            <button
              className="sidebar-logo sidebar-logo-button"
              onClick={() => dashboard('overview')}
            >
              <span className="logo-icon">📝</span>
              <span className="logo-text">SyncDoc</span>
            </button>
          </div>
          <nav className="sidebar-nav" aria-label="Điều hướng chính">
            {navigationItems.map((item) => (
              <button
                key={item.page}
                className={`nav-item ${item.page === 'documents' ? 'active' : ''}`}
                onClick={() => dashboard(item.page)}
              >
                <span className="item-icon" aria-hidden="true">
                  {item.icon}
                </span>
                {item.label}
              </button>
            ))}
          </nav>
        </div>
        <div className="sidebar-footer">
          <div className="user-mini-card">
            <div className="user-avatar-circle">{initial}</div>
            <div className="user-info-text">
              <div className="user-name">{user?.name}</div>
              <div className="user-email">{user?.email}</div>
            </div>
          </div>
        </div>
      </aside>
      <div className="dashboard-main">
        <header className="dashboard-topbar sync-editor-topbar">
          <div className="sync-editor-breadcrumb">
            <button onClick={() => navigate(`/workspaces/${workspaceId}`)}>
              {workspaceName || 'Workspace'}
            </button>
            <span>/</span>
            <span>Tài liệu</span>
          </div>
          <details className="sync-editor-user">
            <summary>
              <span className="user-avatar-circle">{initial}</span>
              <span>{user?.name}</span>
              <span aria-hidden="true">▾</span>
            </summary>
            <div>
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
