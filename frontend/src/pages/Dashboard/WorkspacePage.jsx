import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { workspaceApi } from '../../api/workspaceApi';
import { documentApi } from '../../api/documentApi';
import WorkspaceMembers from '../../components/workspace/WorkspaceMembers';
import WorkspaceActions from '../../components/workspace/WorkspaceActions';
import WorkspaceActivities from '../../components/workspace/WorkspaceActivities';
import WorkspaceChat from '../../components/workspace/WorkspaceChat';
import DocumentList from '../../components/workspace/DocumentList';
import ThemeToggle from '../../components/ThemeToggle';
import './Workspace.css';
import './WorkspacePage.css';

// Trang bên trong một Workspace: tổng quan, tài liệu và hoạt động
const WorkspacePage = () => {
  const { workspaceId } = useParams();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [workspace, setWorkspace] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('workspace');
  const [searchText, setSearchText] = useState('');
  const [documentTitle, setDocumentTitle] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [members, setMembers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [membersError, setMembersError] = useState('');
  const [memberReloadKey, setMemberReloadKey] = useState(0);
  const memberCount = membersLoading || membersError ? '—' : members.length;

  useEffect(() => {
    const controller = new AbortController();
    setMembersLoading(true);
    setMembersError('');
    workspaceApi
      .getMembers(workspaceId, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setMembers(data.members || []);
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          setMembersError(
            err.response?.data?.message || 'Không thể tải thành viên.'
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setMembersLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [workspaceId, memberReloadKey]);

  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    const fetchWorkspace = async () => {
      setLoading(true);
      setError('');
      try {
        const [workspacesRes, documentsRes] = await Promise.all([
          workspaceApi.getWorkspaces({ signal: controller.signal }),
          documentApi.getDocuments(workspaceId, { signal: controller.signal }),
        ]);
        if (!current) return;
        const list = workspacesRes.data.workspaces || [];
        const currentWorkspace = list.find((item) => item._id === workspaceId);
        if (currentWorkspace) {
          setWorkspace(currentWorkspace);
          setDocuments(documentsRes.data.documents || []);
        } else {
          setError(
            'Không tìm thấy Workspace hoặc bạn không có quyền truy cập.'
          );
        }
      } catch (err) {
        if (!current) return;
        setError(
          err.response?.data?.message ||
            'Không thể tải thông tin Workspace. Vui lòng kiểm tra kết nối!'
        );
      } finally {
        if (current) setLoading(false);
      }
    };
    fetchWorkspace();
    return () => {
      current = false;
      controller.abort();
    };
  }, [workspaceId]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const openDocument = (documentId) => {
    navigate(`/workspaces/${workspaceId}/documents/${documentId}/editor`);
  };

  const handleCreateDocument = async (e) => {
    e.preventDefault();
    const title = documentTitle.trim();
    if (!title || creating) return;

    try {
      setCreating(true);
      setCreateError('');
      const res = await documentApi.createDocument(workspaceId, {
        title,
      });
      setDocumentTitle('');
      openDocument(res.data.document._id);
    } catch (err) {
      setCreateError(err.response?.data?.message || 'Không thể tạo tài liệu.');
    } finally {
      setCreating(false);
    }
  };

  const canCreateDocuments = ['owner', 'editor'].includes(workspace?.role);
  const filteredDocuments = documents.filter((document) =>
    (document.title || '').toLowerCase().includes(searchText.toLowerCase())
  );

  const userInitial = user?.name ? user.name.charAt(0).toUpperCase() : 'U';
  const tabItems = [
    { id: 'workspace', label: 'Tổng quan' },
    { id: 'documents', label: 'Tài liệu' },
    { id: 'chat', label: 'Chat' },
    { id: 'members', label: 'Thành viên' },
    { id: 'activity', label: 'Hoạt động' },
  ];

  return (
    <div className="dashboard-layout">
      <aside className="dashboard-sidebar">
        <div>
          <div className="sidebar-header">
            <button
              className="sidebar-logo workspace-logo-button"
              onClick={() => navigate('/dashboard')}
            >
              <span className="logo-text">SyncDoc</span>
            </button>
          </div>
          <nav className="sidebar-nav">
            <button className="nav-item" onClick={() => navigate('/dashboard')}>
              <span>Trang chủ</span>
            </button>
            <div className="workspace-sidebar-label">KHÔNG GIAN LÀM VIỆC</div>
            {tabItems.map((item) => (
              <button
                key={item.id}
                className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
                onClick={() => setActiveTab(item.id)}
              >
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>
        <div className="sidebar-footer">
          <div className="user-mini-card">
            <div className="user-avatar-circle">{userInitial}</div>
            <div className="user-info-text">
              <div className="user-name">{user?.name}</div>
              <div className="user-email">{user?.email}</div>
            </div>
          </div>
          <button
            className="workspace-logout"
            onClick={() => navigate('/account/password')}
          >
            Đổi mật khẩu
          </button>
          <button className="workspace-logout" onClick={handleLogout}>
            Đăng xuất
          </button>
        </div>
      </aside>

      <div className="dashboard-main">
        <header className="dashboard-topbar">
          <div className="workspace-breadcrumb">
            <button onClick={() => navigate('/dashboard')}>
              Workspace của tôi
            </button>
            <span>/</span>
            <strong>{workspace?.name || 'Workspace'}</strong>
          </div>
          <div className="workspace-top-actions">
            <ThemeToggle />
            <div className="workspace-top-user">
              <div className="user-avatar-circle">{userInitial}</div>
              <span>{user?.name}</span>
            </div>
          </div>
        </header>

        <main className="dashboard-content-area workspace-content">
          {loading ? (
            <div className="workspace-message">
              Đang tải thông tin Workspace...
            </div>
          ) : error ? (
            <div className="workspace-message workspace-error">
              <h2>Không thể mở Workspace</h2>
              <p>{error}</p>
              <button
                className="create-workspace-btn"
                onClick={() => navigate('/dashboard')}
              >
                Quay lại trang chủ
              </button>
            </div>
          ) : (
            <>
              <div className="workspace-heading">
                <div>
                  <div className="workspace-eyebrow">KHÔNG GIAN LÀM VIỆC</div>
                  <h1>{workspace.name}</h1>
                  <p>Nơi quản lý tài liệu và theo dõi hoạt động của nhóm.</p>
                </div>
                <WorkspaceActions
                  workspace={workspace}
                  onUpdated={setWorkspace}
                  onDeleted={() =>
                    navigate('/dashboard', { state: { page: 'workspaces' } })
                  }
                />
              </div>

              <div className="workspace-tabs">
                {tabItems.map((item) => (
                  <button
                    key={item.id}
                    className={`workspace-tab ${activeTab === item.id ? 'selected' : ''}`}
                    onClick={() => setActiveTab(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {activeTab === 'workspace' && (
                <section className="workspace-panel">
                  <div className="workspace-panel-title">
                    <div>
                      <h2>Tổng quan Workspace</h2>
                      <p>Thông tin chung về không gian làm việc của bạn.</p>
                    </div>
                    <span className="workspace-role-badge">
                      {workspace.role === 'owner' ? 'Chủ nhóm' : workspace.role}
                    </span>
                  </div>
                  <div className="workspace-info-grid">
                    <div className="workspace-info-card">
                      <div>
                        <p>Tài liệu</p>
                        <h3>{documents.length}</h3>
                        <small>Tài liệu trong Workspace</small>
                      </div>
                    </div>
                    <div className="workspace-info-card">
                      <div>
                        <p>Thành viên</p>
                        <h3>{memberCount}</h3>
                        <small>
                          {membersError
                            ? 'Chưa tải được số thành viên'
                            : 'Các thành viên trong nhóm'}
                        </small>
                      </div>
                    </div>
                    <div className="workspace-info-card">
                      <div>
                        <p>Ngày tạo</p>
                        <h3>
                          {workspace.createdAt
                            ? new Date(workspace.createdAt).toLocaleDateString(
                                'vi-VN'
                              )
                            : '—'}
                        </h3>
                        <small>Thời điểm khởi tạo</small>
                      </div>
                    </div>
                  </div>
                  <div className="workspace-panel-title workspace-lower-title">
                    <div>
                      <h2>Bắt đầu làm việc</h2>
                      <p>Chọn khu vực bạn muốn truy cập.</p>
                    </div>
                  </div>
                  <div className="workspace-shortcuts">
                    <button onClick={() => setActiveTab('members')}>
                      <div>
                        <strong>Thành viên</strong>
                        <small>Xem thành viên và quản lý quyền truy cập</small>
                      </div>
                    </button>
                    <button onClick={() => setActiveTab('documents')}>
                      <div>
                        <strong>Tài liệu</strong>
                        <small>Xem và quản lý tài liệu của nhóm</small>
                      </div>
                    </button>
                    <button onClick={() => setActiveTab('chat')}>
                      <div>
                        <strong>Chat</strong>
                        <small>Trò chuyện với các thành viên trong nhóm</small>
                      </div>
                    </button>
                    <button onClick={() => setActiveTab('activity')}>
                      <div>
                        <strong>Hoạt động</strong>
                        <small>Theo dõi những thay đổi trong Workspace</small>
                      </div>
                    </button>
                  </div>
                </section>
              )}

              {activeTab === 'documents' && (
                <section className="workspace-panel">
                  <div className="workspace-panel-title">
                    <div>
                      <h2>Tài liệu</h2>
                      <p>Danh sách tài liệu thuộc Workspace này.</p>
                    </div>
                  </div>
                  <div className="workspace-search">
                    <input
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      placeholder="Tìm tài liệu..."
                    />
                  </div>
                  {canCreateDocuments && (
                    <form
                      className="workspace-create-document"
                      onSubmit={handleCreateDocument}
                    >
                      <label htmlFor="new-document-title">
                        Tạo tài liệu mới
                      </label>
                      <div>
                        <input
                          id="new-document-title"
                          value={documentTitle}
                          onChange={(e) => setDocumentTitle(e.target.value)}
                          placeholder="Tên tài liệu"
                          required
                        />
                        <button
                          type="submit"
                          disabled={creating || !documentTitle.trim()}
                        >
                          {creating ? 'Đang tạo...' : 'Tạo tài liệu'}
                        </button>
                      </div>
                      {createError && (
                        <p className="workspace-page-error" role="alert">
                          {createError}
                        </p>
                      )}
                    </form>
                  )}
                  {filteredDocuments.length === 0 ? (
                    <div className="workspace-empty-state">
                      <h3>
                        {searchText
                          ? 'Không tìm thấy tài liệu phù hợp'
                          : 'Chưa có tài liệu nào'}
                      </h3>
                      <p>
                        {searchText
                          ? 'Thử tìm với từ khóa khác.'
                          : 'Tài liệu được tạo trong Workspace sẽ hiển thị tại đây.'}
                      </p>
                    </div>
                  ) : (
                    <DocumentList
                      documents={filteredDocuments}
                      workspaceId={workspaceId}
                      canEdit={canCreateDocuments}
                      onDocumentsChange={setDocuments}
                    />
                  )}
                </section>
              )}

              {activeTab === 'chat' && (
                <section className="workspace-panel">
                  <WorkspaceChat
                    key={workspaceId}
                    workspaceId={workspaceId}
                    user={user}
                  />
                </section>
              )}

              {activeTab === 'members' && (
                <section className="workspace-panel">
                  <WorkspaceMembers
                    key={workspaceId}
                    workspaceId={workspaceId}
                    role={workspace.role}
                    members={members}
                    onMembersChange={setMembers}
                    loading={membersLoading}
                    loadError={membersError}
                    onRetry={() => setMemberReloadKey((value) => value + 1)}
                  />
                </section>
              )}

              {activeTab === 'activity' && (
                <section className="workspace-panel">
                  <WorkspaceActivities
                    key={workspaceId}
                    workspaceId={workspaceId}
                  />
                </section>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
};

export default WorkspacePage;
