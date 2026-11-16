const renderInline = (node) => {
  if (node.type !== 'text') {
    if (node.type === 'hardBreak') return '  \n';
    return (node.content || []).map(renderInline).join('');
  }

  let value = node.text || '';
  for (const mark of node.marks || []) {
    if (mark.type === 'bold') value = `**${value}**`;
    else if (mark.type === 'italic') value = `*${value}*`;
    else if (mark.type === 'strike') value = `~~${value}~~`;
    else if (mark.type === 'code') value = `\`${value}\``;
    else if (mark.type === 'underline') value = `<u>${value}</u>`;
    else if (mark.type === 'link')
      value = `[${value}](${mark.attrs?.href || ''})`;
    else if (mark.type === 'textColor')
      value = `<span style="color:${mark.attrs?.color}">${value}</span>`;
    else if (mark.type === 'fontSize')
      value = `<span style="font-size:${mark.attrs?.size}">${value}</span>`;
    else if (mark.type === 'fontFamily')
      value = `<span style="font-family:&quot;${mark.attrs?.family}&quot;">${value}</span>`;
    else if (mark.type === 'textHighlight')
      value = `<mark style="background-color:${mark.attrs?.color}">${value}</mark>`;
  }
  return value;
};

const renderBlock = (node, depth = 0) => {
  const content = (node.content || []).map(renderBlock).join('');
  const inline = (node.content || []).map(renderInline).join('');
  switch (node.type) {
    case 'doc':
      return content;
    case 'paragraph':
      return `${inline}\n\n`;
    case 'heading': {
      const level = Math.min(6, Math.max(1, node.attrs?.level || 1));
      return `${'#'.repeat(level)} ${inline}\n\n`;
    }
    case 'blockquote':
      return (
        content
          .trimEnd()
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n') + '\n\n'
      );
    case 'bulletList':
      return (
        (node.content || [])
          .map(
            (item) =>
              `${'  '.repeat(depth)}- ${renderBlock(item, depth + 1).trim()}\n`
          )
          .join('') + '\n'
      );
    case 'orderedList': {
      const start = node.attrs?.start || 1;
      return (
        (node.content || [])
          .map(
            (item, index) =>
              `${'  '.repeat(depth)}${start + index}. ${renderBlock(item, depth + 1).trim()}\n`
          )
          .join('') + '\n'
      );
    }
    case 'listItem':
      return (node.content || [])
        .map((child) =>
          child.type === 'paragraph'
            ? (child.content || []).map(renderInline).join('')
            : renderBlock(child, depth)
        )
        .join('\n');
    case 'codeBlock':
      return `\`\`\`\n${(node.content || []).map((child) => child.text || '').join('')}\n\`\`\`\n\n`;
    case 'horizontalRule':
      return '---\n\n';
    default:
      return inline || content;
  }
};

export const toMarkdown = (json) => renderBlock(json).trimEnd() + '\n';

const safeFilename = (title) =>
  (title || 'tai-lieu').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim() ||
  'tai-lieu';

const downloadText = (text, filename, type) => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};

export const exportDocument = async (editor, title, format) => {
  const filename = safeFilename(title);
  if (format === 'txt') {
    downloadText(
      `${editor.getText({ blockSeparator: '\n' })}\n`,
      `${filename}.txt`,
      'text/plain;charset=utf-8'
    );
    return;
  }
  if (format === 'md') {
    downloadText(
      toMarkdown(editor.getJSON()),
      `${filename}.md`,
      'text/markdown;charset=utf-8'
    );
    return;
  }
  if (format !== 'pdf') return;

  const { default: html2pdf } = await import('html2pdf.js');

  const content = editor.view.dom.cloneNode(true);
  content
    .querySelectorAll('.ProseMirror-yjs-cursor, .sync-editor-page-break')
    .forEach((node) => node.remove());
  const page = document.createElement('div');
  page.className = 'sync-editor-paper-area sync-export-pdf';
  const heading = document.createElement('h1');
  heading.textContent = title || 'Tài liệu';
  page.append(heading, content);
  Object.assign(page.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: '794px',
    padding: '48px 72px',
    boxSizing: 'border-box',
    background: '#ffffff',
    color: '#1e293b',
    zIndex: '-1',
  });
  document.body.append(page);
  try {
    await html2pdf()
      .set({
        filename: `${filename}.pdf`,
        margin: 0,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['css', 'legacy'], avoid: ['h1', 'h2', 'h3'] },
      })
      .from(page)
      .save();
  } catch {
    window.alert('Không thể tạo tệp PDF. Vui lòng thử lại.');
  } finally {
    page.remove();
  }
};
