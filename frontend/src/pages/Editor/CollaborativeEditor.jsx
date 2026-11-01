import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import axiosClient from '../../api/axiosClient';

const ConnectedEditor = ({ documentInfo, ydoc, provider }) => {
  const [connectionStatus, setConnectionStatus] = useState(
    provider.wsconnected ? 'connected' : 'connecting'
  );

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ history: false }),
      Collaboration.configure({
        document: ydoc,
        field: 'prosemirror',
      }),
    ],
    editable: Boolean(documentInfo.isEditable),
  });

  useEffect(() => {
    const handleStatus = ({ status }) => setConnectionStatus(status);
    provider.on('status', handleStatus);

    return () => provider.off('status', handleStatus);
  }, [provider]);

  if (!editor) {
    return <p>Đang khởi tạo trình soạn thảo...</p>;
  }

  return (
    <main style={{ maxWidth: 900, margin: '40px auto', padding: 24 }}>
      <h1>{documentInfo.document.title}</h1>
      <p>Trạng thái WebSocket: {connectionStatus}</p>

      {!documentInfo.isEditable && (
        <p role="status">Bạn đang ở chế độ chỉ xem.</p>
      )}

      <div
        style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '16px 0' }}
      >
        <button
          type="button"
          aria-pressed={editor.isActive('bold')}
          disabled={!documentInfo.isEditable}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          In đậm
        </button>
        <button
          type="button"
          aria-pressed={editor.isActive('italic')}
          disabled={!documentInfo.isEditable}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          Nghiêng
        </button>
        <button
          type="button"
          aria-pressed={editor.isActive('heading', { level: 1 })}
          disabled={!documentInfo.isEditable}
          onClick={() =>
            editor.chain().focus().toggleHeading({ level: 1 }).run()
          }
        >
          H1
        </button>
        <button
          type="button"
          aria-pressed={editor.isActive('heading', { level: 2 })}
          disabled={!documentInfo.isEditable}
          onClick={() =>
            editor.chain().focus().toggleHeading({ level: 2 }).run()
          }
        >
          H2
        </button>
        <button
          type="button"
          aria-pressed={editor.isActive('bulletList')}
          disabled={!documentInfo.isEditable}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          Bullet list
        </button>
      </div>

      <div
        style={{
          border: '1px solid #94a3b8',
          borderRadius: 8,
          minHeight: 240,
          padding: 16,
        }}
      >
        <EditorContent editor={editor} />
      </div>
    </main>
  );
};

const CollaborativeEditor = () => {
  const { workspaceId, documentId } = useParams();
  const [connection, setConnection] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let disposed = false;
    let ydoc;
    let provider;
    setConnection(null);
    setError('');

    const connect = async () => {
      try {
        const [documentResponse, ticketResponse] = await Promise.all([
          axiosClient.get(`/workspaces/${workspaceId}/documents/${documentId}`),
          axiosClient.post(
            `/workspaces/${workspaceId}/documents/${documentId}/yjs-ticket`
          ),
        ]);

        if (disposed) {
          return;
        }

        ydoc = new Y.Doc();
        provider = new WebsocketProvider(
          import.meta.env.VITE_YJS_URL || 'ws://127.0.0.1:1234',
          `document:${documentId}`,
          ydoc,
          { params: { ticket: ticketResponse.data.ticket } }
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
      provider?.destroy();
      ydoc?.destroy();
    };
  }, [workspaceId, documentId]);

  if (error) {
    return <p role="alert">{error}</p>;
  }

  if (!connection) {
    return <p>Đang mở tài liệu...</p>;
  }

  return (
    <ConnectedEditor
      documentInfo={connection.documentInfo}
      ydoc={connection.ydoc}
      provider={connection.provider}
    />
  );
};

export default CollaborativeEditor;
