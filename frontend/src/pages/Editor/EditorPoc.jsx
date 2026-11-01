import { useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';

const initialContent = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Thử nhập và định dạng nội dung tại đây.' },
      ],
    },
  ],
};

const EditorPoc = () => {
  const [content, setContent] = useState(initialContent);

  const editor = useEditor({
    extensions: [StarterKit],
    content: initialContent,
    onUpdate: ({ editor: currentEditor }) => {
      setContent(currentEditor.getJSON());
    },
  });

  if (!editor) {
    return null;
  }

  return (
    <main style={{ maxWidth: 900, margin: '40px auto', padding: 24 }}>
      <h1>PoC Tiptap Editor</h1>

      <div style={{ display: 'flex', gap: 8, margin: '16px 0' }}>
        <button
          type="button"
          aria-pressed={editor.isActive('bold')}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          In đậm
        </button>

        <button
          type="button"
          aria-pressed={editor.isActive('italic')}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          Nghiêng
        </button>

        <button
          type="button"
          aria-pressed={editor.isActive('heading', { level: 1 })}
          onClick={() =>
            editor.chain().focus().toggleHeading({ level: 1 }).run()
          }
        >
          H1
        </button>

        <button
          type="button"
          aria-pressed={editor.isActive('heading', { level: 2 })}
          onClick={() =>
            editor.chain().focus().toggleHeading({ level: 2 }).run()
          }
        >
          H2
        </button>

        <button
          type="button"
          aria-pressed={editor.isActive('bulletList')}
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

      <h2>Nội dung dạng JSON</h2>
      <pre
        style={{
          padding: 16,
          background: '#f1f5f9',
          overflowX: 'auto',
          whiteSpace: 'pre-wrap',
        }}
      >
        {JSON.stringify(content, null, 2)}
      </pre>
    </main>
  );
};

export default EditorPoc;
