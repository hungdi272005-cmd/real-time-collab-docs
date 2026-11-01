import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { workspaceApi } from '../../api/workspaceApi';
import './WorkspacePage.css';

const WorkspacePage = () => {
  const { workspaceId } = useParams();
  const navigate = useNavigate();
  const [workspace, setWorkspace] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [documentTitle, setDocumentTitle] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  const loadWorkspace = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const [workspacesResponse, documentsResponse] = await Promise.all([
        workspaceApi.getWorkspaces(),
        workspaceApi.getWorkspaceDocuments(workspaceId),
      ]);
      const foundWorkspace = (workspacesResponse.data.workspaces || [])
        .find((item) => item._id === workspaceId);

      if (!foundWorkspace) {
        setError('Bạn không có quyền truy cập Workspace này.');
        return;
      }

      setWorkspace(foundWorkspace);
      setDocuments(documentsResponse.data.documents || []);
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
          'Không thể tải Workspace. Vui lòng thử lại.',
      );
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const handleCreateDocument = async (event) => {
    event.preventDefault();
    const title = documentTitle.trim();
    if (!title) return;

    try {
      setCreating(true);
      setCreateError('');
      const response = await workspaceApi.createWorkspaceDocument(workspaceId, { title });
      const document = response.data.document;
      setDocuments((currentDocuments) => [document, ...currentDocuments]);
      setDocumentTitle('');
      navigate(`/workspaces/${workspaceId}/documents/${document._id}/editor`);
    } catch (requestError) {
      setCreateError(
        requestError.response?.data?.message || 'Không thể tạo tài liệu.',
      );
    } finally {
      setCreating(false);
    }
  };

  if (loading) {
    return <main className="workspace-page"><p>Đang tải Workspace...</p></main>;
  }

  if (error) {
    return (
      <main className="workspace-page">
        <p className="workspace-page-error" role="alert">{error}</p>
        <Link className="workspace-back-link" to="/dashboard">← Về Dashboard</Link>
      </main>
    );
  }

  const canCreateDocuments = ['owner', 'editor'].includes(workspace?.role);

  return (
    <main className="workspace-page">
      <header className="workspace-page-header">
        <div>
          <Link className="workspace-back-link" to="/dashboard">← Dashboard</Link>
          <h1>{workspace.name}</h1>
          <p>
            Vai trò của bạn:{' '}
            <strong>{workspace.role === 'owner' ? 'Chủ nhóm' : workspace.role}</strong>
          </p>
        </div>
        <button type="button" onClick={loadWorkspace}>Làm mới</button>
      </header>

      <section className="workspace-documents">
        <div className="workspace-documents-heading">
          <h2>Tài liệu ({documents.length})</h2>
        </div>

        {canCreateDocuments && (
          <form className="workspace-create-document" onSubmit={handleCreateDocument}>
            <label htmlFor="new-document-title">Tạo tài liệu mới</label>
            <div>
              <input
                id="new-document-title"
                value={documentTitle}
                onChange={(event) => setDocumentTitle(event.target.value)}
                placeholder="Tên tài liệu"
                required
              />
              <button type="submit" disabled={creating || !documentTitle.trim()}>
                {creating ? 'Đang tạo...' : 'Tạo tài liệu'}
              </button>
            </div>
            {createError && <p className="workspace-page-error" role="alert">{createError}</p>}
          </form>
        )}

        {documents.length === 0 ? (
          <div className="workspace-empty-documents">
            <h3>Workspace chưa có tài liệu</h3>
            <p>
              {canCreateDocuments
                ? 'Tạo tài liệu đầu tiên để bắt đầu soạn thảo cùng nhóm.'
                : 'Chưa có tài liệu nào được tạo trong Workspace này.'}
            </p>
          </div>
        ) : (
          <div className="workspace-document-list">
            {documents.map((document) => (
              <button
                className="workspace-document-card"
                key={document._id}
                type="button"
                onClick={() => navigate(
                  `/workspaces/${workspaceId}/documents/${document._id}/editor`,
                )}
              >
                <span className="workspace-document-icon" aria-hidden="true">📄</span>
                <span className="workspace-document-info">
                  <strong>{document.title}</strong>
                  <small>
                    Cập nhật: {new Date(document.updatedAt).toLocaleString('vi-VN')}
                  </small>
                </span>
                <span className="workspace-document-open">Mở →</span>
              </button>
            ))}
          </div>
        )}
      </section>
    </main>
  );
};

export default WorkspacePage;
