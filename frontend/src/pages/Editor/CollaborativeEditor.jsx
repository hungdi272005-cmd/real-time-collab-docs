import { useEffect, useState, useSyncExternalStore } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { resolveYjsUrl } from '../../api/serviceUrls';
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
  Subscript,
  Superscript,
  ParagraphFormat,
  tableExtensions,
  Image,
} from './editorExtensions';
import {
  collectParticipants,
  createPresenceUser,
  normalizeLink,
} from './editorUtils';
import EditorFooter from './EditorFooter';
import { Pagination } from './Pagination';
import { EditorShortcuts } from './editorShortcuts';
import { createPersistenceTracker } from './documentPersistence';
import { createRealtimeConnection } from './realtimeConnection';
import CommentPanel from './CommentPanel';
import { CommentHighlights } from './commentAnchors';
import { SearchHighlights } from './SearchHighlights';

const ConnectedEditor = ({
  documentInfo,
  ydoc,
  provider,
  workspaceId,
  onReconnect,
  persistenceTracker,
  realtimeState,
}) => {
  const navigate = useNavigate();
  const [connectionStatus, setConnectionStatus] = useState(
    provider.wsconnected ? 'connected' : 'connecting'
  );
  const [synced, setSynced] = useState(provider.synced);
  const [hasSynced, setHasSynced] = useState(provider.synced);
  const [presence, setPresence] = useState([]);
  const [commentsVisible, setCommentsVisible] = useState(true);
  const saveState = useSyncExternalStore(
    persistenceTracker.subscribe,
    persistenceTracker.getSnapshot
  );

  useEffect(() => {
    const updatePresence = () =>
      setPresence(collectParticipants(provider.awareness.getStates()));
    provider.awareness.on('change', updatePresence);
    updatePresence();
    return () => provider.awareness.off('change', updatePresence);
  }, [provider]);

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
      Subscript,
      Superscript,
      ParagraphFormat,
      ...tableExtensions,
      Image,
      Pagination,
      EditorShortcuts,
      CommentHighlights,
      SearchHighlights,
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
    documentInfo.isEditable &&
    synced &&
    connectionStatus === 'connected' &&
    realtimeState.phase === 'connected'
  );
  const canExport =
    hasSynced &&
    realtimeState.phase !== 'blocked' &&
    ['owner', 'editor', 'viewer'].includes(documentInfo.role);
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
          <button
            className="wm-button"
            type="button"
            aria-expanded={commentsVisible}
            aria-controls="sync-editor-comment-sidebar"
            onClick={() => setCommentsVisible((visible) => !visible)}
          >
            {commentsVisible ? 'Ẩn bình luận' : 'Hiện bình luận'}
          </button>
          <div className="sync-editor-status-group">
            <div
              className={`sync-editor-status is-${connectionStatus}`}
              role="status"
              title="Trạng thái này cho biết kênh cộng tác thời gian thực có hoạt động hay không; nó không xác nhận nội dung đã được lưu vào cơ sở dữ liệu."
            >
              <i aria-hidden="true" />
              {realtimeState.phase === 'connected'
                ? connectionLabel
                : realtimeState.phase === 'syncing'
                  ? 'Cộng tác: Đang đồng bộ'
                  : realtimeState.phase === 'connecting'
                    ? 'Cộng tác: Đang kết nối'
                    : 'Cộng tác: Mất kết nối'}
              {['retrying', 'offline', 'blocked'].includes(
                realtimeState.phase
              ) && (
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
      {realtimeState.message && (
        <div className="sync-editor-readonly" role="status">
          {realtimeState.message} Nội dung đang mở được giữ nguyên; tạm khóa
          chỉnh sửa cho đến khi kết nối và quyền được xác nhận lại.
        </div>
      )}
      {!documentInfo.isEditable && (
        <div className="sync-editor-readonly" role="status">
          <strong>Chế độ chỉ xem.</strong> Bạn có thể đọc và sao chép nội dung;
          chỉ chủ nhóm và biên tập viên được chỉnh sửa.
        </div>
      )}
      <div
        className={`sync-editor-workspace${commentsVisible ? '' : ' is-sidebar-hidden'}`}
      >
        <div className="sync-editor-document-column">
          <div className="sync-editor-frame">
            {editor && (
              <EditorToolbar
                editor={editor}
                disabled={!canEdit}
                canExport={canExport}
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
            <EditorFooter
              editor={editor}
              isEditable={documentInfo.isEditable}
            />
          )}
        </div>
        {editor && (
          <aside
            className="sync-editor-sidebar"
            id="sync-editor-comment-sidebar"
            hidden={!commentsVisible}
          >
            <CommentPanel
              editor={editor}
              workspaceId={workspaceId}
              documentId={documentInfo.document._id}
              role={documentInfo.role}
              connected={realtimeState.phase === 'connected'}
            />
          </aside>
        )}
      </div>
    </>
  );
};

const CollaborativeEditor = () => {
  const { workspaceId, documentId } = useParams();
  const [connection, setConnection] = useState(null);
  const [realtimeState, setRealtimeState] = useState({
    phase: 'connecting',
    message: '',
  });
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
    const ydoc = new Y.Doc();
    const provider = new WebsocketProvider(
      resolveYjsUrl({
        apiUrl: import.meta.env.VITE_API_URL,
        yjsUrl: import.meta.env.VITE_YJS_URL,
        pageUrl: window.location.href,
      }),
      `document:${documentId}`,
      ydoc,
      { disableBc: true, connect: false }
    );
    const persistenceTracker = createPersistenceTracker(provider, ydoc);
    const manager = createRealtimeConnection({
      provider,
      authorize: async (signal) => {
        const [documentResponse, ticketResponse] = await Promise.all([
          documentApi.getDocument(workspaceId, documentId, {
            signal,
          }),
          documentApi.getYjsTicket(workspaceId, documentId, {
            signal,
          }),
        ]);

        return {
          ticket: ticketResponse.data.ticket,
          documentInfo: documentResponse.data,
        };
      },
      onAccess: (documentInfo) =>
        setConnection((current) =>
          current?.provider === provider
            ? { ...current, documentInfo }
            : current
        ),
    });
    provider.awareness.setLocalStateField('user', createPresenceUser(user));

    setConnection({
      manager,
      persistenceTracker,
      documentInfo: null,
      ydoc,
      provider,
    });
    const unsubscribe = manager.subscribe(() =>
      setRealtimeState(manager.getSnapshot())
    );
    manager.start();

    return () => {
      unsubscribe();
      manager.destroy();
      persistenceTracker.destroy();
      provider.destroy();
      ydoc.destroy();
    };
  }, [workspaceId, documentId, user]);

  return (
    <EditorShell workspaceId={workspaceId} workspaceName={workspaceName}>
      {!connection?.documentInfo ? (
        <div className="sync-editor-message" role="status">
          <p>{realtimeState.message || 'Đang mở tài liệu...'}</p>
          {['retrying', 'offline', 'blocked'].includes(realtimeState.phase) && (
            <button
              className="wm-button wm-primary"
              onClick={() => connection?.manager.reconnect()}
            >
              Thử lại
            </button>
          )}
        </div>
      ) : (
        <ConnectedEditor
          key={documentId}
          realtimeState={realtimeState}
          persistenceTracker={connection.persistenceTracker}
          documentInfo={connection.documentInfo}
          ydoc={connection.ydoc}
          provider={connection.provider}
          workspaceId={workspaceId}
          onReconnect={connection.manager.reconnect}
        />
      )}
    </EditorShell>
  );
};

export default CollaborativeEditor;
