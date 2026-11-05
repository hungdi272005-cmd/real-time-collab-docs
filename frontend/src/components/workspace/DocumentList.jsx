import { useNavigate } from 'react-router-dom';
import DocumentActions from './DocumentActions';

export default function DocumentList({
  documents,
  workspaceId,
  canEdit,
  onDocumentsChange,
  layout = 'list',
}) {
  const navigate = useNavigate();
  const grid = layout === 'grid';
  const updateDocument = (updated, documentId) => {
    onDocumentsChange((items) =>
      updated
        ? items.map((item) => (item._id === documentId ? updated : item))
        : items.filter((item) => item._id !== documentId)
    );
  };
  return (
    <div className={grid ? 'document-grid' : 'workspace-document-list'}>
      {documents.map((document) => (
        <div className="wm-document-row" key={document._id}>
          <button
            type="button"
            className={grid ? 'document-card' : 'workspace-document-card'}
            onClick={() =>
              navigate(
                `/workspaces/${workspaceId}/documents/${document._id}/editor`
              )
            }
          >
            <span
              className={
                grid ? 'document-card-icon' : 'workspace-document-icon'
              }
              aria-hidden="true"
            >
              📄
            </span>
            <span
              className={
                grid ? 'document-card-main' : 'workspace-document-info'
              }
            >
              <strong>{document.title}</strong>
              <small>
                Cập nhật:{' '}
                {document.updatedAt
                  ? new Date(document.updatedAt).toLocaleString('vi-VN')
                  : '—'}
              </small>
            </span>
            <span
              className={
                grid ? 'document-open-label' : 'workspace-document-open'
              }
            >
              Mở →
            </span>
          </button>
          {canEdit && (
            <DocumentActions
              workspaceId={workspaceId}
              document={document}
              onChange={updateDocument}
            />
          )}
        </div>
      ))}
    </div>
  );
}
