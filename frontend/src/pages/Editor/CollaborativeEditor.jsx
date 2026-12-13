import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { resolveYjsUrl } from '../../api/serviceUrls';
import { documentApi } from '../../api/documentApi';
import { documentTabApi } from '../../api/documentTabApi';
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
import AiPanel from './AiPanel';
import { CommentHighlights } from './commentAnchors';
import { SearchHighlights } from './SearchHighlights';
import DocumentTabBar from './DocumentTabBar';
import DeleteTabDialog, { shouldSkipDeleteTabConfirm } from './DeleteTabDialog';
import WorkspaceDialog from '../../components/workspace/WorkspaceDialog';
import {
  applyMove,
  listenForTabChanges,
  neighbourAfterDelete,
  pickActiveTab,
  roomNameFor,
} from './documentTabs';

const ConnectedEditor = ({
  documentInfo,
  ydoc,
  provider,
  workspaceId,
  onReconnect,
  persistenceTracker,
  realtimeState,
  tabId,
  tabBar,
  tabExport,
}) => {
  const navigate = useNavigate();
  const [connectionStatus, setConnectionStatus] = useState(
    provider.wsconnected ? 'connected' : 'connecting'
  );
  const [synced, setSynced] = useState(provider.synced);
  const [hasSynced, setHasSynced] = useState(provider.synced);
  const [presence, setPresence] = useState([]);
  // Thanh bên phải chỉ mở một panel: 'comments', 'ai' hoặc null (ẩn).
  const [sidebar, setSidebar] = useState('comments');
  // Giữ panel AI sau lần mở đầu để kết quả không mất khi chuyển qua bình luận.
  const [aiMounted, setAiMounted] = useState(false);
  const toggleSidebar = (panel) => {
    if (panel === 'ai') setAiMounted(true);
    setSidebar((current) => (current === panel ? null : panel));
  };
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
            aria-expanded={sidebar === 'comments'}
            aria-controls="sync-editor-comment-sidebar"
            onClick={() => toggleSidebar('comments')}
          >
            {sidebar === 'comments' ? 'Ẩn bình luận' : 'Hiện bình luận'}
          </button>
          <button
            className={`wm-button sync-editor-ai-toggle${sidebar === 'ai' ? ' is-active' : ''}`}
            type="button"
            aria-expanded={sidebar === 'ai'}
            aria-controls="sync-editor-ai-sidebar"
            title="Tóm tắt, viết lại hoặc sửa chính tả đoạn đang chọn"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => toggleSidebar('ai')}
          >
            ✦ Trợ lý AI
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
      {tabBar}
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
        className={`sync-editor-workspace${sidebar ? '' : ' is-sidebar-hidden'}`}
      >
        <div className="sync-editor-document-column">
          <div className="sync-editor-frame">
            {editor && (
              <EditorToolbar
                editor={editor}
                disabled={!canEdit}
                canExport={canExport}
                documentTitle={documentInfo.document.title}
                workspaceId={workspaceId}
                documentId={documentInfo.document._id}
                tabExport={tabExport}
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
            hidden={sidebar !== 'comments'}
          >
            <CommentPanel
              editor={editor}
              workspaceId={workspaceId}
              documentId={documentInfo.document._id}
              tabId={tabId}
              role={documentInfo.role}
              connected={realtimeState.phase === 'connected'}
            />
          </aside>
        )}
        {editor && aiMounted && (
          <aside
            className="sync-editor-sidebar"
            id="sync-editor-ai-sidebar"
            hidden={sidebar !== 'ai'}
          >
            <AiPanel
              editor={editor}
              workspaceId={workspaceId}
              documentId={documentInfo.document._id}
              tabId={tabId}
              isEditable={Boolean(documentInfo.isEditable)}
              canEdit={canEdit}
            />
          </aside>
        )}
      </div>
    </>
  );
};

const TAB_REFRESH_MS = 15000;

const CollaborativeEditor = () => {
  const { workspaceId, documentId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTabId = searchParams.get('tab');
  const [connection, setConnection] = useState(null);
  const [realtimeState, setRealtimeState] = useState({
    phase: 'connecting',
    message: '',
  });
  const [workspaceName, setWorkspaceName] = useState('Workspace');
  const [tabsState, setTabsState] = useState({
    documentId: null,
    tabs: null,
    previous: [],
  });
  const [tabsError, setTabsError] = useState('');
  const [tabActionError, setTabActionError] = useState('');
  const [tabNotice, setTabNotice] = useState('');
  const [tabBusy, setTabBusy] = useState(false);
  // Tab đang chờ xác nhận xóa: { tab, error }.
  const [pendingDelete, setPendingDelete] = useState(null);
  // Hành động rời tab đang chờ xác nhận vì còn thay đổi chưa lưu.
  const [pendingLeave, setPendingLeave] = useState(null);
  const tabsRequest = useRef(0);
  const { user } = useAuth();

  const tabs = tabsState.documentId === documentId ? tabsState.tabs : null;
  const previousTabs =
    tabsState.documentId === documentId ? tabsState.previous : [];
  const activeTab = tabs
    ? pickActiveTab(tabs, requestedTabId, previousTabs)
    : null;
  const activeTabId = activeTab?._id ?? null;

  // Mọi danh sách tab đi qua đây. Danh sách nhận sau luôn thắng: phản hồi của
  // request cũ về muộn bị bỏ qua.
  const receiveTabs = useCallback(
    (nextTabs) => {
      tabsRequest.current += 1;
      setTabsState((current) => ({
        documentId,
        tabs: nextTabs,
        previous: current.documentId === documentId ? current.tabs || [] : [],
      }));
      setTabsError('');
    },
    [documentId]
  );
  const refreshTabs = useCallback(
    async (signal) => {
      const request = ++tabsRequest.current;
      try {
        const { data } = await documentTabApi.list(workspaceId, documentId, {
          signal,
        });
        if (request === tabsRequest.current && !signal?.aborted)
          receiveTabs(data.tabs);
      } catch (error) {
        if (signal?.aborted || request !== tabsRequest.current) return;
        const status = error.response?.status;
        if (status === 403)
          setTabsError('Bạn không có quyền truy cập tài liệu này.');
        else if (status === 404)
          setTabsError('Tài liệu không tồn tại hoặc đã bị xóa.');
        // Lỗi mạng: giữ danh sách hiện có, lần làm mới sau sẽ thử lại.
      }
    },
    [workspaceId, documentId, receiveTabs]
  );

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

  // Danh sách tab: tải ngay, nhận thông báo đẩy qua kết nối Yjs và làm mới
  // định kỳ để vẫn đúng khi server Yjs chạy ở tiến trình riêng.
  useEffect(() => {
    const controller = new AbortController();
    setTabNotice('');
    setTabActionError('');
    void refreshTabs(controller.signal);
    const refreshVisible = () => {
      if (!document.hidden) void refreshTabs(controller.signal);
    };
    const timer = setInterval(refreshVisible, TAB_REFRESH_MS);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [refreshTabs]);

  // URL luôn chỉ đúng tab đang mở (chia sẻ link, F5 không đổi tab).
  useEffect(() => {
    if (!activeTabId || activeTabId === requestedTabId) return;
    const removed =
      requestedTabId && previousTabs.find((tab) => tab._id === requestedTabId);
    if (removed)
      setTabNotice(
        `Tab “${removed.title}” vừa bị xóa. Đã chuyển sang tab “${activeTab.title}”.`
      );
    const next = new URLSearchParams(searchParams);
    next.set('tab', activeTabId);
    setSearchParams(next, { replace: true });
    // Chỉ chạy khi tab cần mở khác tab trên URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTabId, requestedTabId]);

  // Mỗi tab một Y.Doc, một provider và một phòng Yjs riêng.
  useEffect(() => {
    if (!activeTabId) return undefined;
    const tabId = activeTabId;
    const ydoc = new Y.Doc();
    const provider = new WebsocketProvider(
      resolveYjsUrl({
        apiUrl: import.meta.env.VITE_API_URL,
        yjsUrl: import.meta.env.VITE_YJS_URL,
        pageUrl: window.location.href,
      }),
      roomNameFor(documentId, tabId),
      ydoc,
      { disableBc: true, connect: false }
    );
    const persistenceTracker = createPersistenceTracker(provider, ydoc);
    // Có sửa cục bộ mà máy chủ chưa xác nhận lưu?
    let unsavedLocalEdits = false;
    const trackLocalEdit = (_update, origin) => {
      if (origin !== provider) unsavedLocalEdits = true;
    };
    ydoc.on('update', trackLocalEdit);
    const stopSaveWatch = persistenceTracker.subscribe(() => {
      if (persistenceTracker.getSnapshot() === 'saved')
        unsavedLocalEdits = false;
    });
    const stopTabEvents = listenForTabChanges(provider, () => {
      void refreshTabs();
    });
    const manager = createRealtimeConnection({
      provider,
      authorize: async (signal) => {
        const [documentResponse, ticketResponse] = await Promise.all([
          documentApi.getDocument(workspaceId, documentId, {
            signal,
          }),
          documentApi.getYjsTicket(workspaceId, documentId, { signal }, tabId),
        ]);

        return {
          ticket: ticketResponse.data.ticket,
          documentInfo: documentResponse.data,
        };
      },
      onAccess: (documentInfo) => {
        if (Array.isArray(documentInfo.tabs)) receiveTabs(documentInfo.tabs);
        setConnection((current) =>
          current?.provider === provider
            ? { ...current, documentInfo }
            : current
        );
      },
    });
    provider.awareness.setLocalStateField('user', createPresenceUser(user));

    setConnection((current) => ({
      tabId,
      manager,
      persistenceTracker,
      hasUnsavedEdits: () =>
        unsavedLocalEdits && persistenceTracker.getSnapshot() !== 'saved',
      documentInfo: null,
      // Giữ tiêu đề tài liệu trong lúc chuyển tab để bố cục không nhảy.
      lastDocumentInfo: current?.documentInfo || current?.lastDocumentInfo,
      ydoc,
      provider,
    }));
    const unsubscribe = manager.subscribe(() =>
      setRealtimeState(manager.getSnapshot())
    );
    manager.start();

    return () => {
      unsubscribe();
      stopSaveWatch();
      stopTabEvents();
      ydoc.off('update', trackLocalEdit);
      manager.destroy();
      persistenceTracker.destroy();
      provider.destroy();
      ydoc.destroy();
    };
  }, [workspaceId, documentId, activeTabId, user, refreshTabs, receiveTabs]);

  // Người khác vừa xóa tab đang chờ xác nhận: đóng hộp thoại.
  useEffect(() => {
    if (
      pendingDelete &&
      tabs &&
      !tabBusy &&
      !tabs.some((tab) => tab._id === pendingDelete.tab._id)
    )
      setPendingDelete(null);
  }, [tabs, pendingDelete, tabBusy]);

  // Bị chặn (vé 404, socket 4004...) có thể là do tab vừa bị xóa: tải lại
  // danh sách để tự chuyển sang tab còn lại.
  useEffect(() => {
    if (realtimeState.phase === 'blocked') void refreshTabs();
  }, [realtimeState.phase, refreshTabs]);

  // Còn thay đổi chưa được máy chủ xác nhận lưu: hỏi trước khi rời tab.
  const leaveTab = (proceed) => {
    if (connection?.hasUnsavedEdits?.()) setPendingLeave(() => proceed);
    else proceed();
  };
  const openTab = (tabId, { replace = false } = {}) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tabId);
    setSearchParams(next, { replace });
  };
  const runTabAction = async (action, fallbackMessage) => {
    setTabBusy(true);
    setTabActionError('');
    try {
      return await action();
    } catch (error) {
      setTabActionError(error.response?.data?.message || fallbackMessage);
      void refreshTabs();
      return null;
    } finally {
      setTabBusy(false);
    }
  };
  const selectTab = (tabId) => {
    if (tabId === activeTabId) return;
    leaveTab(() => {
      setTabNotice('');
      setTabActionError('');
      openTab(tabId);
    });
  };
  const createTab = () =>
    leaveTab(() =>
      runTabAction(async () => {
        const { data } = await documentTabApi.create(workspaceId, documentId);
        await refreshTabs();
        setTabNotice('');
        openTab(data.tab._id);
      }, 'Không thể tạo tab mới.')
    );
  const renameTab = (tab, title) =>
    runTabAction(async () => {
      await documentTabApi.rename(workspaceId, documentId, tab._id, title);
      await refreshTabs();
      return true;
    }, 'Không thể đổi tên tab.');
  const moveTab = (tab, afterTabId) =>
    runTabAction(async () => {
      // Hiển thị thứ tự mới ngay; danh sách từ server sẽ xác nhận lại.
      tabsRequest.current += 1;
      setTabsState((current) => ({
        ...current,
        tabs: applyMove(current.tabs || [], tab._id, afterTabId),
      }));
      await documentTabApi.move(workspaceId, documentId, tab._id, afterTabId);
      await refreshTabs();
    }, 'Không thể sắp xếp lại tab.');
  const userId = user?.id || user?._id;
  const performDeleteTab = async (tab, { fromDialog }) => {
    if (!tab || tabBusy) return;
    setTabBusy(true);
    try {
      const neighbour =
        tab._id === activeTabId ? neighbourAfterDelete(tabs, tab._id) : null;
      await documentTabApi.remove(workspaceId, documentId, tab._id);
      setPendingDelete(null);
      if (neighbour) openTab(neighbour._id, { replace: true });
      setTabNotice('');
      setTabActionError('');
      await refreshTabs();
    } catch (error) {
      const message = error.response?.data?.message || 'Không thể xóa tab.';
      // Đang mở hộp thoại: báo lỗi ngay trong đó (ví dụ khi là tab cuối cùng).
      if (fromDialog) setPendingDelete({ tab, error: message });
      else setTabActionError(message);
      void refreshTabs();
    } finally {
      setTabBusy(false);
    }
  };
  const deleteTab = (tab) => {
    if (shouldSkipDeleteTabConfirm(userId))
      void performDeleteTab(tab, { fromDialog: false });
    else setPendingDelete({ tab, error: '' });
  };
  const loadTabsForExport = async () => {
    const { data } = await documentTabApi.content(workspaceId, documentId);
    return data.tabs.map((tab) => ({
      title: tab.title,
      content: tab.content,
      isCurrent: tab._id === activeTabId,
    }));
  };

  const documentInfo =
    connection?.tabId === activeTabId ? connection?.documentInfo : null;
  const headerInfo = documentInfo || connection?.lastDocumentInfo;
  const tabBar = tabs && (
    <DocumentTabBar
      tabs={tabs}
      activeTabId={activeTabId}
      canEdit={Boolean(headerInfo?.isEditable)}
      busy={tabBusy}
      error={tabActionError}
      notice={tabNotice}
      onSelect={selectTab}
      onCreate={createTab}
      onRename={renameTab}
      onMove={moveTab}
      onDelete={deleteTab}
    />
  );
  const leaveDialog = pendingLeave && (
    <WorkspaceDialog
      className="wm-workspace-dialog"
      title="Thay đổi chưa được lưu"
      description="Máy chủ chưa xác nhận đã lưu nội dung bạn vừa sửa trong tab này."
      onClose={() => setPendingLeave(null)}
      footer={
        <div className="wm-dialog-footer">
          <button
            className="wm-button wm-primary"
            type="button"
            onClick={() => setPendingLeave(null)}
          >
            Ở lại tab này
          </button>
          <button
            className="wm-button"
            type="button"
            onClick={() => {
              const proceed = pendingLeave;
              setPendingLeave(null);
              proceed();
            }}
          >
            Vẫn chuyển tab
          </button>
        </div>
      }
    >
      <div className="wm-workspace-form">
        <div className="wm-workspace-delete-note">
          <p>
            Chuyển tab lúc này có thể làm mất phần chưa gửi lên máy chủ. Hãy chờ
            trạng thái <strong>Đã lưu</strong> rồi chuyển tab.
          </p>
        </div>
      </div>
    </WorkspaceDialog>
  );
  const deleteDialog = pendingDelete && (
    <DeleteTabDialog
      key={pendingDelete.tab._id}
      tab={pendingDelete.tab}
      userId={userId}
      busy={tabBusy}
      error={pendingDelete.error}
      onCancel={() => setPendingDelete(null)}
      onConfirm={() =>
        performDeleteTab(pendingDelete.tab, { fromDialog: true })
      }
    />
  );

  return (
    <EditorShell workspaceId={workspaceId} workspaceName={workspaceName}>
      {deleteDialog}
      {leaveDialog}
      {tabsError ? (
        <div className="sync-editor-message" role="status">
          <p>{tabsError}</p>
        </div>
      ) : !documentInfo ? (
        <>
          {headerInfo && (
            <div className="sync-editor-heading">
              <div className="sync-editor-title-block">
                <h1>{headerInfo.document.title}</h1>
              </div>
            </div>
          )}
          {tabBar}
          <div className="sync-editor-message" role="status">
            <p>
              {realtimeState.message ||
                (tabs ? 'Đang mở tab...' : 'Đang mở tài liệu...')}
            </p>
            {['retrying', 'offline', 'blocked'].includes(
              realtimeState.phase
            ) && (
              <button
                className="wm-button wm-primary"
                onClick={() => connection?.manager.reconnect()}
              >
                Thử lại
              </button>
            )}
          </div>
        </>
      ) : (
        <ConnectedEditor
          key={`${documentId}:${activeTabId}`}
          realtimeState={realtimeState}
          persistenceTracker={connection.persistenceTracker}
          documentInfo={documentInfo}
          ydoc={connection.ydoc}
          provider={connection.provider}
          workspaceId={workspaceId}
          tabId={activeTabId}
          tabBar={tabBar}
          tabExport={{
            tabCount: tabs?.length || 1,
            tabTitle: activeTab?.title,
            loadTabs: loadTabsForExport,
          }}
          onReconnect={connection.manager.reconnect}
        />
      )}
    </EditorShell>
  );
};

export default CollaborativeEditor;
