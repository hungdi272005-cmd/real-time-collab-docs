import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { documentApi } from '../../api/documentApi';
import { workspaceApi } from '../../api/workspaceApi';
import EditorShell from './EditorShell';
import EditorToolbar from './EditorToolbar';
import {
  Underline,
  Link,
  TextAlign,
  CollaborationPresence,
  TextColor,
  FontSize,
  TextHighlight,
  FontFamily,
} from './editorExtensions';
import { normalizeLink } from './editorUtils';
import EditorFooter from './EditorFooter';
import { Pagination } from './Pagination';
import { EditorShortcuts } from './editorShortcuts';

const ConnectedEditor = ({
  documentInfo,
  ydoc,
  provider,
  workspaceId,
  onReconnect,
}) => {
  const navigate = useNavigate();
  const [connectionStatus, setConnectionStatus] = useState(
    provider.wsconnected ? 'connected' : 'connecting'
  );
  const [synced, setSynced] = useState(provider.synced);
  const [hasSynced, setHasSynced] = useState(provider.synced);
  const [presence, setPresence] = useState([]);
  const [saveState, setSaveState] = useState('waiting');
  const lastConfirmedVector = useRef(null);

  useEffect(() => {
    const updatePresence = () => {
      const states = Array.from(provider.awareness.getStates().entries());
      const participants = new Map();
      states.forEach(([clientId, state]) => {
        if (!state.user?.name) return;
        const key = state.user.id || clientId;
        if (!participants.has(key))
          participants.set(key, { clientId, ...state.user });
      });
      setPresence(Array.from(participants.values()));
    };
    provider.awareness.on('change', updatePresence);
    updatePresence();
    return () => provider.awareness.off('change', updatePresence);
  }, [provider]);

  useEffect(() => {
    const updateSaveState = () => {
      const persistence = Array.from(provider.awareness.getStates().values())
        .map((state) => state.persistence)
        .find(Boolean);
      if (persistence?.status === 'error') {
        setSaveState('error');
        return;
      }

      if (persistence?.status === 'saved') {
        if (!persistence.stateVector) {
          setSaveState('unverified');
          return;
        }
        try {
          lastConfirmedVector.current = Y.decodeStateVector(
            Uint8Array.from(atob(persistence.stateVector), (character) =>
              character.charCodeAt(0)
            )
          );
        } catch {
          setSaveState('unverified');
          return;
        }
      }

      if (!hasSynced) {
        setSaveState(provider.wsconnected ? 'waiting' : 'offline');
        return;
      }

      const persisted = lastConfirmedVector.current;
      if (!persisted) {
        setSaveState(provider.wsconnected ? 'waiting' : 'offline');
        return;
      }

      const current = Y.decodeStateVector(Y.encodeStateVector(ydoc));
      const hasPendingChanges = Array.from(current.entries()).some(
        ([clientId, clock]) => clock > (persisted.get(clientId) || 0)
      );
      if (!hasPendingChanges) {
        setSaveState('saved');
        return;
      }

      setSaveState(provider.wsconnected ? 'saving' : 'offline');
    };
    const updateStatus = () => updateSaveState();
    provider.awareness.on('change', updateStatus);
    provider.on('status', updateStatus);
    ydoc.on('update', updateStatus);
    updateStatus();
    return () => {
      provider.awareness.off('change', updateStatus);
      provider.off('status', updateStatus);
      ydoc.off('update', updateStatus);
    };
  }, [provider, ydoc, hasSynced]);

  const editor = useEditor({
    shouldRerenderOnTransaction: false,
    extensions: [
      StarterKit.configure({ history: false }),
      Underline,
      Link,
      TextAlign,
      TextColor,
      FontSize,
      TextHighlight,
      FontFamily,
      Pagination,
      EditorShortcuts,
      Collaboration.configure({ document: ydoc, field: 'prosemirror' }),
      CollaborationPresence.configure({ awareness: provider.awareness }),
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
  const connectionLabel =
    connectionStatus === 'disconnected'
      ? 'Cộng tác: Mất kết nối'
      : connectionStatus === 'connecting'
        ? 'Cộng tác: Đang kết nối'
        : !synced
          ? 'Cộng tác: Đang đồng bộ'
          : 'Cộng tác: Đã kết nối';
  const saveLabels = {
    waiting: 'Lưu: Chờ xác nhận',
    saving: 'Lưu: Đang lưu',
    saved: 'Đã lưu',
    offline: 'Lưu: Chưa xác nhận',
    error: 'Lỗi lưu',
    unverified: 'Lưu: Chưa xác minh',
  };
  return (
    <>
      <div className="sync-editor-heading">
        <div className="sync-editor-title-block">
          <button
            className="sync-editor-back"
            type="button"
            aria-label="Quay lại danh sách tài liệu"
            title="Quay lại danh sách tài liệu"
            onClick={() =>
              navigate('/dashboard', {
                state: { page: 'documents', workspaceId },
              })
            }
          >
            ←
          </button>
          <h1>{documentInfo.document.title}</h1>
        </div>
        <div className="sync-editor-heading-tools">
          <div className="sync-editor-status-group">
            <div
              className={`sync-editor-status is-${connectionStatus}`}
              role="status"
              title="Trạng thái này cho biết kênh cộng tác thời gian thực có hoạt động hay không; nó không xác nhận nội dung đã được lưu vào cơ sở dữ liệu."
            >
              <i aria-hidden="true" />
              {connectionLabel}
              {connectionStatus === 'disconnected' && (
                <button className="wm-button" onClick={onReconnect}>
                  Kết nối lại
                </button>
              )}
            </div>
            {documentInfo.isEditable && (
              <span
                className={`sync-editor-save is-${saveState}`}
                role="status"
                title={
                  saveState === 'saved'
                    ? 'Máy chủ đã xác nhận lưu toàn bộ nội dung hiện tại.'
                    : saveState === 'error'
                      ? 'Máy chủ báo lỗi khi ghi dữ liệu; nội dung hiện tại chưa được xác nhận lưu.'
                      : saveState === 'offline'
                        ? 'Chưa có xác nhận lưu cho nội dung hiện tại.'
                        : 'Trạng thái lưu chỉ chuyển sang Đã lưu sau khi máy chủ xác nhận nội dung hiện tại.'
                }
              >
                {saveLabels[saveState]}
              </span>
            )}
          </div>
          <div
            className="sync-editor-presence"
            aria-label="Người trong tài liệu"
          >
            <span>{presence.length} người</span>
            <div className="sync-editor-avatars">
              {presence.slice(0, 6).map((person) => (
                <span
                  className="sync-editor-avatar"
                  key={person.clientId}
                  title={person.name}
                  style={{ '--presence-color': person.color }}
                >
                  {person.name.charAt(0).toUpperCase()}
                </span>
              ))}
              {presence.length > 6 && (
                <span className="sync-editor-avatar sync-editor-avatar-more">
                  +{presence.length - 6}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
      {!documentInfo.isEditable && (
        <div className="sync-editor-readonly" role="status">
          <strong>Chế độ chỉ xem.</strong> Bạn có thể đọc và sao chép nội dung;
          chỉ chủ nhóm và biên tập viên được chỉnh sửa.
        </div>
      )}
      <div className="sync-editor-frame">
        {editor && (
          <EditorToolbar
            editor={editor}
            disabled={!canEdit}
            documentTitle={documentInfo.document.title}
          />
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
  const { user } = useAuth();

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
        const palette = ['#2563eb', '#9333ea', '#059669', '#d97706', '#db2777'];
        const identity = user?._id || user?.email || user?.name || 'user';
        const colorIndex = Array.from(identity).reduce(
          (hash, character) => (hash * 31 + character.charCodeAt(0)) >>> 0,
          0
        );
        provider.awareness.setLocalStateField('user', {
          id: user?._id || null,
          name: user?.name || 'Thành viên',
          color: palette[colorIndex % palette.length],
        });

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
  }, [workspaceId, documentId, retryKey, user]);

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
          workspaceId={workspaceId}
          onReconnect={() => setRetryKey((value) => value + 1)}
        />
      )}
    </EditorShell>
  );
};

export default CollaborativeEditor;
