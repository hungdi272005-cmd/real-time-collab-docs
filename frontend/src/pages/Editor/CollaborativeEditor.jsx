import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { documentApi } from '../../api/documentApi';
import { workspaceApi } from '../../api/workspaceApi';
import EditorShell from './EditorShell';
import EditorToolbar from './EditorToolbar';
import { Underline, Link, TextAlign } from './editorExtensions';
import { normalizeLink } from './editorUtils';
import EditorFooter from './EditorFooter';

const ConnectedEditor = ({
  documentInfo,
  ydoc,
  provider,
  workspaceName,
  workspaceId,
  onReconnect,
}) => {
  const navigate = useNavigate();
  const [connectionStatus, setConnectionStatus] = useState(
    provider.wsconnected ? 'connected' : 'connecting'
  );
  const [synced, setSynced] = useState(provider.synced);
  const [hasSynced, setHasSynced] = useState(provider.synced);
  const editor = useEditor({
    shouldRerenderOnTransaction: false,
    extensions: [
      StarterKit.configure({ history: false }),
      Underline,
      Link,
      TextAlign,
      Collaboration.configure({ document: ydoc, field: 'prosemirror' }),
    ],
    editable: Boolean(documentInfo.isEditable && provider.synced),
    editorProps: {
      attributes: { 'aria-label': 'Nội dung tài liệu', spellcheck: 'true' },
      handleClick: (_view, _position, event) => {
        const anchor = event.target.closest?.('a[href]');
        if (!anchor) return false;
        event.preventDefault();
        const href = normalizeLink(anchor.getAttribute('href'));
        if (
          href &&
          (!documentInfo.isEditable || event.ctrlKey || event.metaKey)
        )
          window.open(href, '_blank', 'noopener,noreferrer');
        return !documentInfo.isEditable || event.ctrlKey || event.metaKey;
      },
    },
  });
  useEffect(() => {
    const handleStatus = ({ status }) => setConnectionStatus(status);
    const handleSync = (value) => {
      setSynced(value);
      if (value) setHasSynced(true);
    };
    provider.on('status', handleStatus);
    provider.on('sync', handleSync);
    // Connection may finish before the editor mounts.
    setConnectionStatus(provider.wsconnected ? 'connected' : 'connecting');
    handleSync(provider.synced);
    return () => {
      provider.off('status', handleStatus);
      provider.off('sync', handleSync);
    };
  }, [provider]);
  const canEdit = Boolean(
    documentInfo.isEditable && synced && connectionStatus === 'connected'
  );
  useEffect(() => {
    if (editor && editor.isEditable !== canEdit) editor.setEditable(canEdit);
  }, [editor, canEdit]);
  const status =
    connectionStatus === 'disconnected'
      ? 'Mất kết nối'
      : !synced
        ? 'Đang đồng bộ tài liệu...'
        : 'Đã kết nối trực tiếp';
  return (
    <>
      <button
        className="sync-editor-back"
        onClick={() =>
          navigate('/dashboard', { state: { page: 'documents', workspaceId } })
        }
      >
        ← Tất cả tài liệu
      </button>
      <div className="sync-editor-heading">
        <div>
          <h1>{documentInfo.document.title}</h1>
          <p>{workspaceName || 'Workspace'}</p>
        </div>
        <div
          className={`sync-editor-status is-${connectionStatus}`}
          role="status"
        >
          <i aria-hidden="true" />
          {status}
          {connectionStatus === 'disconnected' && (
            <button className="wm-button" onClick={onReconnect}>
              Kết nối lại
            </button>
          )}
        </div>
      </div>
      {!documentInfo.isEditable && (
        <div className="sync-editor-readonly" role="status">
          <strong>Chế độ chỉ xem.</strong> Bạn có thể đọc và sao chép nội dung;
          chỉ chủ nhóm và biên tập viên được chỉnh sửa.
        </div>
      )}
      <div className="sync-editor-frame">
        {documentInfo.isEditable && editor && (
          <EditorToolbar editor={editor} disabled={!canEdit} />
        )}
        <div className="sync-editor-paper-area">
          {!hasSynced && (
            <div className="sync-editor-loading" role="status">
              Đang tải nội dung tài liệu...
            </div>
          )}
          {editor ? (
            <EditorContent editor={editor} />
          ) : (
            <p>Đang khởi tạo trình soạn thảo...</p>
          )}
        </div>
      </div>
      {editor && (
        <EditorFooter editor={editor} isEditable={documentInfo.isEditable} />
      )}
    </>
  );
};

const CollaborativeEditor = () => {
  const { workspaceId, documentId } = useParams();
  const [retryKey, setRetryKey] = useState(0);
  const [connection, setConnection] = useState(null);
  const [error, setError] = useState('');
  const [workspaceName, setWorkspaceName] = useState('Workspace');

  // The workspace label must not delay document loading or refetch on reconnect.
  useEffect(() => {
    const controller = new AbortController();
    setWorkspaceName('Workspace');
    workspaceApi
      .getWorkspaces({ signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted)
          setWorkspaceName(
            data.workspaces?.find((item) => item._id === workspaceId)?.name ||
              'Workspace'
          );
      })
      .catch(() => {});
    return () => controller.abort();
  }, [workspaceId]);

  useEffect(() => {
    let disposed = false;
    const controller = new AbortController();
    let ydoc;
    let provider;
    setConnection(null);
    setError('');

    const connect = async () => {
      try {
        const [documentResponse, ticketResponse] = await Promise.all([
          documentApi.getDocument(workspaceId, documentId, {
            signal: controller.signal,
          }),
          documentApi.getYjsTicket(workspaceId, documentId, {
            signal: controller.signal,
          }),
        ]);

        if (disposed) {
          return;
        }

        ydoc = new Y.Doc();
        provider = new WebsocketProvider(
          import.meta.env.VITE_YJS_URL || 'ws://127.0.0.1:1234',
          `document:${documentId}`,
          ydoc,
          {
            params: { ticket: ticketResponse.data.ticket },
            // Route all document changes through the server's role checks.
            disableBc: true,
          }
        );

        setConnection({
          documentInfo: documentResponse.data,
          ydoc,
          provider,
        });
      } catch (requestError) {
        if (!disposed) {
          setError(
            requestError.response?.data?.message ||
              'Không thể tải tài liệu hoặc tạo kết nối cộng tác.'
          );
        }
      }
    };

    connect();

    return () => {
      disposed = true;
      controller.abort();
      provider?.destroy();
      ydoc?.destroy();
    };
  }, [workspaceId, documentId, retryKey]);

  return (
    <EditorShell workspaceId={workspaceId} workspaceName={workspaceName}>
      {error ? (
        <div className="sync-editor-message" role="alert">
          <p>{error}</p>
          <button
            className="wm-button wm-primary"
            onClick={() => setRetryKey((value) => value + 1)}
          >
            Thử lại
          </button>
        </div>
      ) : !connection ? (
        <div className="sync-editor-message" role="status">
          Đang mở tài liệu...
        </div>
      ) : (
        <ConnectedEditor
          documentInfo={connection.documentInfo}
          ydoc={connection.ydoc}
          provider={connection.provider}
          workspaceName={workspaceName}
          workspaceId={workspaceId}
          onReconnect={() => setRetryKey((value) => value + 1)}
        />
      )}
    </EditorShell>
  );
};

export default CollaborativeEditor;
