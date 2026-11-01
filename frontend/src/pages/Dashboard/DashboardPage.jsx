import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { workspaceApi } from '../../api/workspaceApi';
import { documentApi } from '../../api/documentApi';
import './Dashboard.css';

const sanitizeEditorHtml = (html) => {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const allowedTags = new Set([
    'P',
    'DIV',
    'BR',
    'STRONG',
    'B',
    'EM',
    'I',
    'U',
    'H1',
    'H2',
    'H3',
    'UL',
    'OL',
    'LI',
    'BLOCKQUOTE',
    'A',
  ]);

  const cleanNode = (node) => {
    [...node.childNodes].forEach((child) => {
      if (child.nodeType !== Node.ELEMENT_NODE) return;
      if (!allowedTags.has(child.tagName)) {
        cleanNode(child);
        child.replaceWith(...child.childNodes);
        return;
      }

      [...child.attributes].forEach((attribute) => {
        if (child.tagName === 'A' && attribute.name === 'href') {
          try {
            const url = new URL(attribute.value, window.location.origin);
            if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) {
              child.removeAttribute(attribute.name);
            }
          } catch {
            child.removeAttribute(attribute.name);
          }
        } else if (attribute.name === 'style') {
          const align = child.style.textAlign;
          if (['left', 'center', 'right', 'justify'].includes(align)) {
            child.setAttribute('style', `text-align: ${align}`);
          } else {
            child.removeAttribute(attribute.name);
          }
        } else {
          child.removeAttribute(attribute.name);
        }
      });

      if (child.tagName === 'A') {
        child.setAttribute('target', '_blank');
        child.setAttribute('rel', 'noopener noreferrer');
      }
      cleanNode(child);
    });
  };

  cleanNode(parsed.body);
  return parsed.body.innerHTML;
};

const DashboardPage = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [workspaces, setWorkspaces] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [workspaceName, setWorkspaceName] = useState('');
  const [creating, setCreating] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState('overview');
  const [selectedWorkspace, setSelectedWorkspace] = useState(null);
  const [searchText, setSearchText] = useState('');
  const [documentWorkspaceId, setDocumentWorkspaceId] = useState('');
  const [documents, setDocuments] = useState([]);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [documentsError, setDocumentsError] = useState('');
  const [documentReloadKey, setDocumentReloadKey] = useState(0);
  const [documentSearchText, setDocumentSearchText] = useState('');
  const [isCreateDocumentOpen, setIsCreateDocumentOpen] = useState(false);
  const [documentTitle, setDocumentTitle] = useState('');
  const [creatingDocument, setCreatingDocument] = useState(false);
  const [createDocumentError, setCreateDocumentError] = useState('');
  const [openedDocument, setOpenedDocument] = useState(null);
  const [editorHtml, setEditorHtml] = useState('');
  const [editorSaveStatus, setEditorSaveStatus] = useState('');
  const [loadedEditorKey, setLoadedEditorKey] = useState('');
  const [editorDirty, setEditorDirty] = useState(false);
  const [editorLoading, setEditorLoading] = useState(false);
  const [editorLoadError, setEditorLoadError] = useState('');
  const [editorCanEdit, setEditorCanEdit] = useState(false);
  const [editorRetryKey, setEditorRetryKey] = useState(0);
  const editorRef = useRef(null);
  const editorHtmlRef = useRef('');

  useEffect(() => {
    fetchWorkspaces();
  }, []);

  const activeWorkspaceId =
    documentWorkspaceId || selectedWorkspace?._id || workspaces[0]?._id || '';
  const activeDocumentWorkspace = workspaces.find(
    (workspace) => workspace._id === activeWorkspaceId
  );
  const canCreateInActiveWorkspace = ['owner', 'editor'].includes(
    activeDocumentWorkspace?.role
  );

  useEffect(() => {
    if (currentPage !== 'documents' || !activeWorkspaceId) return;

    let isCurrent = true;
    setDocumentsLoading(true);
    setDocumentsError('');
    documentApi
      .getDocuments(activeWorkspaceId)
      .then((res) => {
        if (isCurrent) {
          setDocuments(
            Array.isArray(res.data.documents) ? res.data.documents : []
          );
        }
      })
      .catch((err) => {
        if (isCurrent) {
          setDocumentsError(
            err.response?.data?.message || 'Không thể tải danh sách tài liệu.'
          );
          setDocuments([]);
        }
      })
      .finally(() => {
        if (isCurrent) setDocumentsLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [currentPage, activeWorkspaceId, documentReloadKey]);

  useEffect(() => {
    if (!openedDocument || !activeWorkspaceId) return;

    const storageKey = `syncdoc:draft:${activeWorkspaceId}:${openedDocument._id}`;
    let isCurrent = true;
    setEditorLoading(true);
    setEditorLoadError('');
    setLoadedEditorKey('');
    setEditorCanEdit(false);
    setEditorDirty(false);
    setEditorSaveStatus('Đang tải nội dung từ máy chủ...');

    documentApi
      .getDocument(activeWorkspaceId, openedDocument._id)
      .then((res) => {
        if (!isCurrent) return;
        const localDraft = localStorage.getItem(storageKey);
        const content = localDraft
          ? sanitizeEditorHtml(localDraft)
          : sanitizeEditorHtml(res.data.document?.content || '');

        setOpenedDocument(res.data.document || openedDocument);
        editorHtmlRef.current = content;
        if (editorRef.current) editorRef.current.innerHTML = content;
        setEditorHtml(content);
        setEditorDirty(false);
        setEditorCanEdit(Boolean(res.data.isEditable));
        setLoadedEditorKey(storageKey);
        setEditorSaveStatus(
          localDraft ? 'Đã tải bản nháp trên thiết bị' : 'Đã mở tài liệu'
        );
      })
      .catch((err) => {
        if (!isCurrent) return;
        setEditorLoadError(
          err.response?.data?.message || 'Không thể tải nội dung tài liệu.'
        );
        setEditorSaveStatus('Không thể kết nối máy chủ');
      })
      .finally(() => {
        if (isCurrent) setEditorLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [openedDocument?._id, activeWorkspaceId, editorRetryKey]);

  useEffect(() => {
    if (!openedDocument || !activeWorkspaceId) return;

    const storageKey = `syncdoc:draft:${activeWorkspaceId}:${openedDocument._id}`;
    if (loadedEditorKey !== storageKey || !editorDirty || !editorCanEdit)
      return;

    const contentToSave = sanitizeEditorHtml(editorHtml);
    const timeoutId = window.setTimeout(() => {
      setEditorSaveStatus('Đang lưu trên thiết bị...');
      try {
        localStorage.setItem(storageKey, contentToSave);
        if (editorHtmlRef.current === editorHtml) setEditorDirty(false);
        setEditorSaveStatus('Đã lưu trên thiết bị');
      } catch {
        setEditorSaveStatus('Không thể lưu trên thiết bị');
      }
    }, 500);

    return () => window.clearTimeout(timeoutId);
  }, [
    editorHtml,
    editorDirty,
    editorCanEdit,
    openedDocument?._id,
    activeWorkspaceId,
    loadedEditorKey,
  ]);

  const fetchWorkspaces = async () => {
    try {
      setLoading(true);
      setError('');
      const res = await workspaceApi.getWorkspaces();
      setWorkspaces(
        Array.isArray(res.data.workspaces) ? res.data.workspaces : []
      );
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Không thể tải danh sách Workspace. Vui lòng kiểm tra backend và đăng nhập lại nếu cần.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCreateWorkspace = async (e) => {
    e.preventDefault();
    if (!workspaceName.trim()) return;
    try {
      setCreating(true);
      const res = await workspaceApi.createWorkspace({
        name: workspaceName.trim(),
      });
      if (res.data.workspace) {
        setWorkspaces((oldWorkspaces) => [
          res.data.workspace,
          ...oldWorkspaces,
        ]);
      }
      setWorkspaceName('');
      setIsModalOpen(false);
      setCurrentPage('workspaces');
    } catch (err) {
      alert(err.response?.data?.message || 'Lỗi khi tạo Workspace!');
    } finally {
      setCreating(false);
    }
  };

  const handleCreateDocument = async (e) => {
    e.preventDefault();
    const title = documentTitle.trim();
    if (!title || !activeWorkspaceId) return;

    try {
      setCreatingDocument(true);
      setCreateDocumentError('');
      const res = await documentApi.createDocument(activeWorkspaceId, {
        title,
      });
      if (res.data.document) {
        setDocuments((current) => [res.data.document, ...current]);
      }
      setDocumentTitle('');
      setIsCreateDocumentOpen(false);
    } catch (err) {
      setCreateDocumentError(
        err.response?.data?.message ||
          'Không thể tạo tài liệu. Vui lòng thử lại.'
      );
    } finally {
      setCreatingDocument(false);
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const openWorkspace = (workspace) => {
    setSelectedWorkspace(workspace);
    setCurrentPage('workspace-detail');
  };

  const goToPage = (page) => {
    if (page === 'documents') {
      setDocumentWorkspaceId(
        selectedWorkspace?._id ||
          documentWorkspaceId ||
          workspaces[0]?._id ||
          ''
      );
    } else if (page !== 'document-detail') {
      setSelectedWorkspace(null);
    }
    setCurrentPage(page);
  };

  const openDocument = (document) => {
    setOpenedDocument(document);
    setCurrentPage('document-detail');
  };

  const formatEditor = (command, value) => {
    editorRef.current?.focus();
    window.document.execCommand(command, false, value);
    if (editorRef.current) {
      const content = editorRef.current.innerHTML;
      editorHtmlRef.current = content;
      setEditorHtml(content);
      setEditorDirty(true);
    }
  };

  const addEditorLink = () => {
    const url = window.prompt('Nhập đường dẫn liên kết:');
    if (url) formatEditor('createLink', url);
  };

  const handleEditorPaste = (event) => {
    event.preventDefault();
    const html = event.clipboardData.getData('text/html');
    if (html) {
      formatEditor('insertHTML', sanitizeEditorHtml(html));
    } else {
      formatEditor('insertText', event.clipboardData.getData('text/plain'));
    }
  };

  const editorText = editorHtml.replace(/<[^>]*>/g, ' ').trim();
  const editorWordCount = editorText
    ? editorText.split(/\s+/).filter(Boolean).length
    : 0;
  const renderEditorButton = (label, command, value) => (
    <button
      type="button"
      className="editor-tool-button"
      aria-label={label}
      title={label}
      disabled={!editorCanEdit || editorLoading || Boolean(editorLoadError)}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => formatEditor(command, value)}
    >
      {label}
    </button>
  );

  const userInitial = user?.name ? user.name.charAt(0).toUpperCase() : 'U';
  const filteredWorkspaces = workspaces.filter((ws) =>
    (ws.name || '').toLowerCase().includes(searchText.toLowerCase())
  );

  const navItems = [
    { id: 'overview', icon: '📊', label: 'Tổng quan' },
    { id: 'workspaces', icon: '👥', label: 'Workspace' },
    { id: 'documents', icon: '📄', label: 'Tài liệu' },
    { id: 'activities', icon: '🕒', label: 'Hoạt động' },
  ];

  const pageTitle = {
    overview: 'Tổng quan',
    workspaces: 'Workspace của tôi',
    documents: 'Tài liệu',
    'document-detail': openedDocument?.title || 'Tài liệu',
    activities: 'Hoạt động',
    'workspace-detail': selectedWorkspace?.name || 'Workspace',
  }[currentPage];

  return (
    <div className="dashboard-layout">
      <aside className="dashboard-sidebar">
        <div>
          <div className="sidebar-header">
            <div className="sidebar-logo">
              <span className="logo-icon">📝</span>
              <span className="logo-text">SyncDoc</span>
            </div>
          </div>
          <nav className="sidebar-nav">
            {navItems.map((item) => (
              <button
                key={item.id}
                className={`nav-item ${currentPage === item.id || (currentPage === 'workspace-detail' && item.id === 'workspaces') || (currentPage === 'document-detail' && item.id === 'documents') ? 'active' : ''}`}
                onClick={() => goToPage(item.id)}
              >
                <span className="item-icon">{item.icon}</span>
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
        </div>
      </aside>

      <div className="dashboard-main">
        <header className="dashboard-topbar">
          <div className="search-box">
            <span>🔍</span>
            <input
              type="text"
              placeholder="Tìm kiếm workspace..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </div>
          <div className="topbar-actions">
            <div className="profile-menu-container">
              <button
                className="profile-trigger-btn"
                onClick={() => setIsProfileOpen(!isProfileOpen)}
              >
                <div className="user-avatar-circle">{userInitial}</div>
                <span style={{ fontSize: '14px', fontWeight: '500' }}>
                  {user?.name}
                </span>
                <span style={{ fontSize: '11px', color: '#94a3b8' }}>▼</span>
              </button>
              {isProfileOpen && (
                <div className="profile-dropdown-menu">
                  <div className="dropdown-user-header">
                    <div className="dropdown-user-name">{user?.name}</div>
                    <div className="dropdown-user-email">{user?.email}</div>
                  </div>
                  <button
                    className="dropdown-item logout"
                    onClick={handleLogout}
                  >
                    <span>🚪</span> Đăng xuất
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="dashboard-content-area">
          {currentPage === 'overview' && (
            <>
              <div className="welcome-banner">
                <div className="welcome-text">
                  <h1>Xin chào, {user?.name}! 👋</h1>
                  <p>
                    Chào mừng bạn trở lại. Bạn muốn tiếp tục dự án nào hôm nay?
                  </p>
                </div>
                <button
                  className="create-workspace-btn"
                  onClick={() => setIsModalOpen(true)}
                >
                  <span>➕</span> Tạo Workspace mới
                </button>
              </div>
              <section className="dashboard-section">
                <div className="section-title-row">
                  <h2>Workspace của tôi ({filteredWorkspaces.length})</h2>
                  <button
                    className="text-action-btn"
                    onClick={() => goToPage('workspaces')}
                  >
                    Xem tất cả →
                  </button>
                </div>
                {renderWorkspaceList()}
              </section>
              <section className="dashboard-section">
                <div className="section-title-row">
                  <h2>Tài liệu gần đây</h2>
                </div>
                <EmptyState
                  icon="📝"
                  title="Chưa có tài liệu nào gần đây"
                  description="Mở khu vực tài liệu để xem hoặc tạo tài liệu trong workspace của bạn."
                  action={
                    <button
                      className="text-action-btn"
                      onClick={() => goToPage('documents')}
                    >
                      Đi đến tài liệu →
                    </button>
                  }
                />
              </section>
            </>
          )}

          {currentPage === 'workspaces' && (
            <>
              <div className="page-heading-row">
                <div>
                  <h1>{pageTitle}</h1>
                  <p>Quản lý và mở các không gian làm việc của bạn.</p>
                </div>
                <button
                  className="create-workspace-btn"
                  onClick={() => setIsModalOpen(true)}
                >
                  ➕ Tạo Workspace mới
                </button>
              </div>
              {renderWorkspaceList()}
            </>
          )}

          {currentPage === 'workspace-detail' && selectedWorkspace && (
            <>
              <button
                className="text-action-btn back-action"
                onClick={() => goToPage('workspaces')}
              >
                ← Quay lại Workspace
              </button>
              <div className="welcome-banner workspace-detail-banner">
                <div className="welcome-text">
                  <h1>📁 {selectedWorkspace.name}</h1>
                  <p>Không gian làm việc của bạn trên SyncDoc.</p>
                </div>
                <span className="workspace-role-badge">Workspace</span>
              </div>
              <div className="workspace-tabs">
                <button className="workspace-tab active">Tổng quan</button>
                <button
                  className="workspace-tab"
                  onClick={() => goToPage('documents')}
                >
                  📄 Tài liệu
                </button>
                <button
                  className="workspace-tab"
                  onClick={() => goToPage('activities')}
                >
                  🕒 Hoạt động
                </button>
              </div>
              <section className="dashboard-section">
                <div className="section-title-row">
                  <h2>Chào mừng đến với {selectedWorkspace.name}</h2>
                </div>
                <EmptyState
                  icon="🚀"
                  title="Workspace đã sẵn sàng"
                  description="Mở tab Tài liệu để xem hoặc tạo tài liệu trong workspace này."
                />
              </section>
            </>
          )}

          {currentPage === 'documents' && (
            <>
              <div className="page-heading-row">
                <div>
                  <h1>📄 Tài liệu</h1>
                  <p>Quản lý tài liệu trong workspace đã chọn.</p>
                </div>
                {workspaces.length > 0 &&
                  !loading &&
                  canCreateInActiveWorkspace && (
                    <button
                      className="create-workspace-btn"
                      onClick={() => {
                        setCreateDocumentError('');
                        setIsCreateDocumentOpen(true);
                      }}
                    >
                      ➕ Tạo tài liệu
                    </button>
                  )}
              </div>
              {loading ? (
                <div className="workspace-message">Đang tải workspace...</div>
              ) : workspaces.length === 0 ? (
                <EmptyState
                  icon="📁"
                  title="Bạn chưa có workspace"
                  description="Tạo hoặc tham gia một workspace trước khi tạo tài liệu."
                  action={
                    <button
                      className="create-workspace-btn"
                      onClick={() => goToPage('workspaces')}
                    >
                      Xem workspace
                    </button>
                  }
                />
              ) : (
                <>
                  <div className="document-toolbar">
                    <label htmlFor="document-workspace">Workspace</label>
                    <select
                      id="document-workspace"
                      value={activeWorkspaceId}
                      onChange={(e) => setDocumentWorkspaceId(e.target.value)}
                    >
                      {workspaces.map((workspace) => (
                        <option key={workspace._id} value={workspace._id}>
                          {workspace.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="search"
                      value={documentSearchText}
                      onChange={(e) => setDocumentSearchText(e.target.value)}
                      placeholder="Tìm tài liệu..."
                      aria-label="Tìm tài liệu"
                    />
                  </div>
                  {documentsLoading ? (
                    <div className="workspace-message">
                      Đang tải tài liệu...
                    </div>
                  ) : documentsError ? (
                    <div className="workspace-error" role="alert">
                      <p>{documentsError}</p>
                      <button
                        className="btn-submit"
                        onClick={() => setDocumentReloadKey((key) => key + 1)}
                      >
                        Thử tải lại
                      </button>
                    </div>
                  ) : documents.filter((doc) =>
                      (doc.title || '')
                        .toLowerCase()
                        .includes(documentSearchText.toLowerCase())
                    ).length === 0 ? (
                    <EmptyState
                      icon="📝"
                      title={
                        documentSearchText
                          ? 'Không tìm thấy tài liệu'
                          : 'Workspace chưa có tài liệu'
                      }
                      description={
                        documentSearchText
                          ? 'Thử từ khóa khác.'
                          : canCreateInActiveWorkspace
                            ? `Tạo tài liệu đầu tiên trong ${activeDocumentWorkspace?.name || 'workspace này'}.`
                            : 'Bạn có quyền xem workspace này. Hãy nhờ owner hoặc editor tạo tài liệu.'
                      }
                      action={
                        !documentSearchText &&
                        canCreateInActiveWorkspace && (
                          <button
                            className="create-workspace-btn"
                            onClick={() => setIsCreateDocumentOpen(true)}
                          >
                            ➕ Tạo tài liệu
                          </button>
                        )
                      }
                    />
                  ) : (
                    <div className="document-grid">
                      {documents
                        .filter((doc) =>
                          (doc.title || '')
                            .toLowerCase()
                            .includes(documentSearchText.toLowerCase())
                        )
                        .map((doc) => (
                          <button
                            key={doc._id}
                            className="document-card"
                            onClick={() => openDocument(doc)}
                          >
                            <span className="document-card-icon">📄</span>
                            <span className="document-card-main">
                              <strong>{doc.title}</strong>
                              <small>
                                Cập nhật{' '}
                                {doc.updatedAt
                                  ? new Date(doc.updatedAt).toLocaleDateString(
                                      'vi-VN'
                                    )
                                  : '—'}
                              </small>
                            </span>
                            <span className="document-open-label">Mở →</span>
                          </button>
                        ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {currentPage === 'document-detail' && openedDocument && (
            <>
              <div className="editor-heading">
                <div>
                  <button
                    className="text-action-btn back-action"
                    onClick={() => goToPage('documents')}
                  >
                    ← Tất cả tài liệu
                  </button>
                  <h1>{openedDocument.title}</h1>
                  <p>{activeDocumentWorkspace?.name || 'Workspace'}</p>
                </div>
                <div className="editor-save-state">
                  <span
                    className={`save-state-dot ${editorSaveStatus.includes('Không') ? 'error' : editorSaveStatus.includes('Đang') ? 'saving' : ''}`}
                  />
                  {editorSaveStatus || 'Bản nháp trên thiết bị'}
                </div>
              </div>
              <div
                className="editor-toolbar"
                role="toolbar"
                aria-label="Định dạng tài liệu"
              >
                <div className="editor-toolbar-group">
                  {renderEditorButton('Hoàn tác', 'undo')}
                  {renderEditorButton('Làm lại', 'redo')}
                </div>
                <span className="editor-toolbar-divider" />
                <select
                  className="editor-style-select"
                  aria-label="Kiểu đoạn văn"
                  defaultValue="p"
                  disabled={
                    !editorCanEdit || editorLoading || Boolean(editorLoadError)
                  }
                  onChange={(event) =>
                    formatEditor('formatBlock', event.target.value)
                  }
                >
                  <option value="p">Văn bản thường</option>
                  <option value="h1">Tiêu đề 1</option>
                  <option value="h2">Tiêu đề 2</option>
                  <option value="h3">Tiêu đề 3</option>
                  <option value="blockquote">Trích dẫn</option>
                </select>
                <span className="editor-toolbar-divider" />
                <div className="editor-toolbar-group">
                  {renderEditorButton('In đậm', 'bold')}
                  {renderEditorButton('In nghiêng', 'italic')}
                  {renderEditorButton('Gạch chân', 'underline')}
                  {renderEditorButton('Bỏ định dạng', 'removeFormat')}
                </div>
                <span className="editor-toolbar-divider" />
                <div className="editor-toolbar-group">
                  {renderEditorButton(
                    'Danh sách dấu đầu dòng',
                    'insertUnorderedList'
                  )}
                  {renderEditorButton('Danh sách đánh số', 'insertOrderedList')}
                  <button
                    type="button"
                    className="editor-tool-button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={addEditorLink}
                    disabled={
                      !editorCanEdit ||
                      editorLoading ||
                      Boolean(editorLoadError)
                    }
                    title="Thêm liên kết"
                  >
                    Liên kết
                  </button>
                </div>
                <span className="editor-toolbar-divider" />
                <div className="editor-toolbar-group">
                  {renderEditorButton('Căn trái', 'justifyLeft')}
                  {renderEditorButton('Căn giữa', 'justifyCenter')}
                  {renderEditorButton('Căn phải', 'justifyRight')}
                </div>
              </div>

              <div className="editor-workspace">
                <div
                  ref={editorRef}
                  className="document-editable-page"
                  contentEditable={
                    editorCanEdit && !editorLoading && !editorLoadError
                  }
                  suppressContentEditableWarning
                  role="textbox"
                  aria-label="Nội dung tài liệu"
                  aria-multiline="true"
                  data-placeholder="Bắt đầu viết nội dung..."
                  onPaste={handleEditorPaste}
                  onInput={(event) => {
                    const content = event.currentTarget.innerHTML;
                    editorHtmlRef.current = content;
                    setEditorHtml(content);
                    setEditorDirty(true);
                  }}
                />
                {editorLoading && (
                  <div className="editor-loading-overlay">
                    Đang tải nội dung từ máy chủ...
                  </div>
                )}
                {editorLoadError && (
                  <div className="editor-loading-overlay editor-error-overlay">
                    <p>{editorLoadError}</p>
                    <button
                      className="btn-submit"
                      onClick={() => setEditorRetryKey((key) => key + 1)}
                    >
                      Thử tải lại
                    </button>
                  </div>
                )}
              </div>
              <div className="editor-footer">
                <span>{editorWordCount} từ</span>
                <span>{editorText.length} ký tự</span>
              </div>
            </>
          )}

          {currentPage === 'activities' && (
            <>
              <div className="page-heading-row">
                <div>
                  <h1>🕒 Hoạt động</h1>
                  <p>Theo dõi các hoạt động gần đây trong Workspace.</p>
                </div>
              </div>
              <EmptyState
                icon="📋"
                title="Chưa có hoạt động"
                description="Các hoạt động gần đây của workspace sẽ hiển thị tại đây."
              />
            </>
          )}
        </main>
      </div>

      {isModalOpen && (
        <div className="modal-overlay" onClick={() => setIsModalOpen(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Tạo Workspace mới</h3>
              <button
                className="modal-close-btn"
                onClick={() => setIsModalOpen(false)}
              >
                ✕
              </button>
            </div>
            <form className="modal-body" onSubmit={handleCreateWorkspace}>
              <div className="form-group">
                <label htmlFor="workspace-name">Tên Workspace</label>
                <input
                  id="workspace-name"
                  type="text"
                  value={workspaceName}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  placeholder="Ví dụ: Đồ án nhóm"
                  required
                />
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-cancel"
                  onClick={() => setIsModalOpen(false)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="btn-submit"
                  disabled={creating}
                >
                  {creating ? 'Đang tạo...' : 'Tạo Workspace'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isCreateDocumentOpen && (
        <div
          className="modal-overlay"
          onClick={() => !creatingDocument && setIsCreateDocumentOpen(false)}
        >
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Tạo tài liệu mới</h3>
              <button
                className="modal-close-btn"
                onClick={() =>
                  !creatingDocument && setIsCreateDocumentOpen(false)
                }
                disabled={creatingDocument}
                aria-label="Đóng"
              >
                ✕
              </button>
            </div>
            <form className="modal-body" onSubmit={handleCreateDocument}>
              <div className="form-group">
                <label htmlFor="document-title">Tên tài liệu</label>
                <input
                  id="document-title"
                  type="text"
                  value={documentTitle}
                  onChange={(e) => {
                    setDocumentTitle(e.target.value);
                    if (createDocumentError) setCreateDocumentError('');
                  }}
                  placeholder="Ví dụ: Kế hoạch dự án"
                  maxLength={120}
                  autoFocus
                  required
                />
              </div>
              {createDocumentError && (
                <p className="form-error" role="alert">
                  {createDocumentError}
                </p>
              )}
              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-cancel"
                  onClick={() => setIsCreateDocumentOpen(false)}
                  disabled={creatingDocument}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="btn-submit"
                  disabled={creatingDocument || !documentTitle.trim()}
                >
                  {creatingDocument ? 'Đang tạo...' : 'Tạo tài liệu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );

  function renderWorkspaceList() {
    if (loading)
      return (
        <div style={{ color: '#94a3b8', padding: '20px 0' }}>
          Đang tải danh sách Workspace...
        </div>
      );
    if (error)
      return (
        <div className="workspace-error">
          <p>{error}</p>
          <button className="btn-submit" onClick={fetchWorkspaces}>
            Thử tải lại
          </button>
        </div>
      );
    if (filteredWorkspaces.length === 0) {
      return (
        <EmptyState
          icon="📂"
          title={
            searchText
              ? 'Không tìm thấy Workspace phù hợp'
              : 'Bạn chưa tham gia Workspace nào'
          }
          description={
            searchText
              ? 'Hãy thử từ khóa khác.'
              : 'Tạo Workspace đầu tiên để bắt đầu làm việc cùng nhóm.'
          }
          action={
            !searchText ? (
              <button
                className="create-workspace-btn"
                onClick={() => setIsModalOpen(true)}
              >
                ➕ Tạo Workspace ngay
              </button>
            ) : null
          }
        />
      );
    }
    return (
      <div className="workspace-grid">
        {filteredWorkspaces.map((ws) => (
          <button
            type="button"
            key={ws._id}
            className="workspace-card"
            onClick={() => openWorkspace(ws)}
          >
            <div className="workspace-card-top">
              <div className="workspace-icon-box">📁</div>
              <div className="workspace-card-info">
                <div className="workspace-title">{ws.name}</div>
                <span className="workspace-role-badge">
                  Không gian làm việc
                </span>
              </div>
            </div>
            <div className="workspace-card-bottom">
              <span>
                Tạo ngày:{' '}
                {ws.createdAt
                  ? new Date(ws.createdAt).toLocaleDateString('vi-VN')
                  : '—'}
              </span>
              <span className="workspace-open-label">Mở Workspace →</span>
            </div>
          </button>
        ))}
      </div>
    );
  }
};

const EmptyState = ({ icon, title, description, action }) => (
  <div className="empty-state-card">
    <div className="empty-state-icon">{icon}</div>
    <h3>{title}</h3>
    <p>{description}</p>
    {action || null}
  </div>
);

export default DashboardPage;
