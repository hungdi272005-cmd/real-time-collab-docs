import { useEffect, useRef, useState } from 'react';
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
import {
  installSaveStatusHandler,
  keepTicketFresh,
} from '../../yjs/ticketedConnection';

const accessErrorMessage = (error) => {
  switch (error?.response?.status) {
    case 401:
      return 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để tiếp tục.';
    case 403:
      return 'Bạn không còn quyền truy cập tài liệu này.';
    case 404:
      return 'Tài liệu đã bị xóa hoặc không còn tồn tại.';
    default:
      return (
        error?.response?.data?.message || 'Không thể kết nối lại tài liệu.'
      );
  }
};

const ConnectedEditor = ({
  documentInfo,
  ydoc,
  provider,
  isEditable,
  accessError,
  accessNotice,
  workspaceName,
  workspaceId,
  onReconnect,
}) => {
  const navigate = useNavigate();
  // editorProps chỉ được tạo một lần; đọc quyền mới nhất qua ref.
  const isEditableRef = useRef(isEditable);
  isEditableRef.current = isEditable;
  const [connectionStatus, setConnectionStatus] = useState(
    provider.wsconnected ? 'connected' : 'connecting'
  );
  const [synced, setSynced] = useState(provider.synced);
  const [hasSynced, setHasSynced] = useState(provider.synced);
  const [saveStatus, setSaveStatus] = useState('saved');
  const editor = useEditor({
    shouldRerenderOnTransaction: false,
    extensions: [
      StarterKit.configure({ history: false }),
      Underline,
      Link,
      TextAlign,
      Collaboration.configure({ document: ydoc, field: 'prosemirror' }),
    ],
    editable: Boolean(isEditable && provider.synced),
    editorProps: {
      attributes: { 'aria-label': 'Nội dung tài liệu', spellcheck: 'true' },
      handleClick: (_view, _position, event) => {
        const anchor = event.target.closest?.('a[href]');
        if (!anchor) return false;
        event.preventDefault();
        const href = normalizeLink(anchor.getAttribute('href'));
        const opensLink =
          !isEditableRef.current || event.ctrlKey || event.metaKey;
        if (href && opensLink)
          window.open(href, '_blank', 'noopener,noreferrer');
        return opensLink;
      },
    },
  });
  useEffect(() => {
    const handleStatus = ({ status }) => {
      setConnectionStatus(status);
      // Server gửi lại 'error' ngay sau khi kết nối nếu vẫn chưa lưu được.
      if (status === 'connected') setSaveStatus('saved');
    };
    const handleSync = (value) => {
      setSynced(value);
      if (value) setHasSynced(true);
    };
    provider.on('status', handleStatus);
    provider.on('sync', handleSync);
    provider.on('save-status', setSaveStatus);
    // Connection may finish before the editor mounts.
    setConnectionStatus(provider.wsconnected ? 'connected' : 'connecting');
    handleSync(provider.synced);
    return () => {
      provider.off('status', handleStatus);
      provider.off('sync', handleSync);
      provider.off('save-status', setSaveStatus);
    };
  }, [provider]);
  const connected = connectionStatus === 'connected';
  const canEdit = Boolean(isEditable && synced && connected && !accessError);
  useEffect(() => {
    if (editor && editor.isEditable !== canEdit) editor.setEditable(canEdit);
  }, [editor, canEdit]);

  // Cảnh báo trước khi đóng tab khi thay đổi có thể chưa được lưu.
  const atRisk =
    isEditable && !accessError && (saveStatus === 'error' || !connected);
  useEffect(() => {
    if (!atRisk) return undefined;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [atRisk]);

  // Có mạng trở lại thì thử ngay, không chờ hết thời gian backoff.
  useEffect(() => {
    window.addEventListener('online', onReconnect);
    return () => window.removeEventListener('online', onReconnect);
  }, [onReconnect]);

  const status = accessError
    ? 'Đã ngắt kết nối'
    : !connected
      ? hasSynced
        ? 'Mất kết nối, đang kết nối lại...'
        : 'Đang kết nối...'
      : !synced
        ? 'Đang đồng bộ tài liệu...'
        : saveStatus === 'error'
          ? 'Chưa lưu được, đang thử lại...'
          : 'Đã kết nối trực tiếp';
  const statusClass = accessError
    ? 'disconnected'
    : connected && saveStatus === 'error'
      ? 'save-error'
      : connectionStatus;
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
        <div className={`sync-editor-status is-${statusClass}`} role="status">
          <i aria-hidden="true" />
          {status}
          {!connected && !accessError && (
            <button className="wm-button" onClick={onReconnect}>
              Kết nối lại
            </button>
          )}
        </div>
      </div>
      {accessError && (
        <div className="sync-editor-alert" role="alert">
          <strong>{accessError}</strong> Nội dung bên dưới chỉ để xem và có thể
          không còn là bản mới nhất.
        </div>
      )}
      {accessNotice && !accessError && (
        <div className="sync-editor-readonly" role="status">
          {accessNotice}
        </div>
      )}
      {!accessError && isEditable && saveStatus === 'error' && (
        <div className="sync-editor-alert" role="alert">
          <strong>Chưa lưu được thay đổi vào cơ sở dữ liệu.</strong> Máy chủ
          đang giữ nội dung và tự thử lưu lại. Bạn vẫn có thể soạn tiếp, nhưng
          đừng đóng trang cho tới khi thông báo này biến mất.
        </div>
      )}
      {!isEditable && !accessError && (
        <div className="sync-editor-readonly" role="status">
          <strong>Chế độ chỉ xem.</strong> Bạn có thể đọc và sao chép nội dung;
          chỉ chủ nhóm và biên tập viên được chỉnh sửa.
        </div>
      )}
      <div className="sync-editor-frame">
        {isEditable && editor && (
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
      {editor && <EditorFooter editor={editor} isEditable={isEditable} />}
    </>
  );
};

const CollaborativeEditor = () => {
  const { workspaceId, documentId } = useParams();
  const [retryKey, setRetryKey] = useState(0);
  const [connection, setConnection] = useState(null);
  const [isEditable, setIsEditable] = useState(false);
  const [accessError, setAccessError] = useState('');
  const [accessNotice, setAccessNotice] = useState('');
  const [error, setError] = useState('');
  const [workspaceName, setWorkspaceName] = useState('Workspace');

  // Thông báo đổi quyền giữ qua lần tải lại, nhưng không sang tài liệu khác.
  useEffect(() => setAccessNotice(''), [workspaceId, documentId]);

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
    let ticketConnection;
    setConnection(null);
    setAccessError('');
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
            // keepTicketFresh mở kết nối để mỗi lần nối lại đều dùng vé còn hạn.
            connect: false,
            // Route all document changes through the server's role checks.
            disableBc: true,
          }
        );
        installSaveStatusHandler(provider);
        let editable = Boolean(
          ticketResponse.data.isEditable ?? documentResponse.data.isEditable
        );
        // Giữ nguyên ydoc khi kết nối lại để thay đổi chưa gửi vẫn được đồng bộ.
        ticketConnection = keepTicketFresh(provider, {
          fetchTicket: (signal) =>
            documentApi
              .getYjsTicket(workspaceId, documentId, { signal })
              .then(({ data }) => data),
          // Server đóng kết nối khi role đổi; vé mới cho biết role hiện tại.
          onTicket: (ticket) => {
            const nextEditable = Boolean(ticket.isEditable);
            if (editable && !nextEditable) {
              // Thay đổi chưa gửi sẽ bị server bỏ qua: tải lại bản của server
              // để không hiển thị nội dung không còn đúng.
              setAccessNotice(
                'Quyền của bạn vừa chuyển sang chỉ xem. Tài liệu đã được tải lại từ máy chủ; thay đổi chưa kịp lưu (nếu có) không được giữ lại.'
              );
              setRetryKey((value) => value + 1);
              return false;
            }
            if (!editable && nextEditable)
              setAccessNotice('Bạn vừa được cấp quyền chỉnh sửa tài liệu này.');
            editable = nextEditable;
            setIsEditable(nextEditable);
            return true;
          },
          onFatal: (fatalError) => {
            setIsEditable(false);
            setAccessError(accessErrorMessage(fatalError));
          },
        });
        ticketConnection.start(ticketResponse.data);

        setIsEditable(editable);
        setConnection({
          documentInfo: documentResponse.data,
          ydoc,
          provider,
          reconnectNow: ticketConnection.reconnectNow,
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
      ticketConnection?.stop();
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
          isEditable={isEditable}
          accessError={accessError}
          accessNotice={accessNotice}
          workspaceName={workspaceName}
          workspaceId={workspaceId}
          onReconnect={connection.reconnectNow}
        />
      )}
    </EditorShell>
  );
};

export default CollaborativeEditor;
