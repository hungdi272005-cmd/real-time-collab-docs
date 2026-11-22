const renderInline = (node) => {
  if (node.type === 'image') {
    const alt = String(node.attrs?.alt || '').replace(/[\[\]]/g, '\\$&');
    const source = String(node.attrs?.src || '').replace(/[()\s]/g, (value) =>
      encodeURIComponent(value)
    );
    return `![${alt}](${source})`;
  }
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

const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        character
      ]
  );

const renderHtmlNode = (node) => {
  if (node.type === 'hardBreak') return '<br>';
  if (node.type === 'image') {
    const source = node.attrs?.src || '';
    if (
      !/^(?:https?:\/\/|data:image\/(?:png|jpeg|gif|webp);base64,)/i.test(
        source
      )
    )
      return '';
    const width = Math.min(100, Math.max(10, Number(node.attrs?.width) || 100));
    return `<img src="${escapeHtml(source)}" alt="${escapeHtml(node.attrs?.alt || '')}" style="width:${width}%">`;
  }
  if (node.type === 'text') {
    let value = escapeHtml(node.text || '');
    for (const mark of node.marks || []) {
      if (mark.type === 'bold') value = `<strong>${value}</strong>`;
      else if (mark.type === 'italic') value = `<em>${value}</em>`;
      else if (mark.type === 'underline') value = `<u>${value}</u>`;
      else if (mark.type === 'strike') value = `<s>${value}</s>`;
      else if (mark.type === 'code') value = `<code>${value}</code>`;
      else if (mark.type === 'subscript') value = `<sub>${value}</sub>`;
      else if (mark.type === 'superscript') value = `<sup>${value}</sup>`;
      else if (
        mark.type === 'link' &&
        /^https?:\/\//i.test(mark.attrs?.href || '')
      )
        value = `<a href="${escapeHtml(mark.attrs.href)}">${value}</a>`;
    }
    return value;
  }
  const content = (node.content || []).map(renderHtmlNode).join('');
  if (node.type === 'bulletList') return `<ul>${content}</ul>`;
  if (node.type === 'orderedList') return `<ol>${content}</ol>`;
  if (node.type === 'listItem') return `<li>${content}</li>`;
  if (node.type === 'blockquote') return `<blockquote>${content}</blockquote>`;
  if (node.type === 'codeBlock')
    return `<pre><code>${escapeHtml((node.content || []).map((child) => child.text || '').join(''))}</code></pre>`;
  if (node.type === 'heading') return `<strong>${content}</strong>`;
  return content;
};

const renderTableCellHtml = (cell) =>
  (cell.content || []).map(renderHtmlNode).join('<br>');

const renderTable = (table) => {
  const rows = table.content || [];
  if (!rows.length) return '';
  const width = rows[0].content?.length || 0;
  const simple =
    width > 0 &&
    rows[0].content.every((cell) => cell.type === 'tableHeader') &&
    rows.every(
      (row) =>
        row.content?.length === width &&
        row.content.every(
          (cell) =>
            (cell.attrs?.colspan || 1) === 1 &&
            (cell.attrs?.rowspan || 1) === 1 &&
            !cell.attrs?.colwidth &&
            (row === rows[0] || cell.type === 'tableCell')
        )
    );
  if (simple) {
    const line = (row) =>
      `| ${row.content
        .map((cell) =>
          (cell.content || [])
            .map((block) => renderBlock(block).trim())
            .join('<br>')
            .replace(/\r?\n/g, '<br>')
            .replace(/\|/g, '\\|')
        )
        .join(' | ')} |`;
    return `${line(rows[0])}\n| ${Array(width).fill('---').join(' | ')} |\n${rows
      .slice(1)
      .map(line)
      .join('\n')}\n\n`;
  }

  // Markdown pipe tables cannot represent merged cells or fixed column widths.
  // HTML is valid in Markdown and retains both without changing the cell text.
  const columns = rows[0].content.flatMap((cell) => {
    const span = cell.attrs?.colspan || 1;
    return Array.from(
      { length: span },
      (_, index) => cell.attrs?.colwidth?.[index]
    );
  });
  const colgroup = columns.some((value) => Number(value) > 0)
    ? `<colgroup>${columns
        .map((value) =>
          Number(value) > 0
            ? `<col style="width:${Math.round(Number(value))}px">`
            : '<col>'
        )
        .join('')}</colgroup>`
    : '';
  const body = rows
    .map(
      (row) =>
        `<tr>${(row.content || [])
          .map((cell) => {
            const tag = cell.type === 'tableHeader' ? 'th' : 'td';
            const span = ['colspan', 'rowspan']
              .filter((name) => Number(cell.attrs?.[name]) > 1)
              .map(
                (name) => ` ${name}="${Math.floor(Number(cell.attrs[name]))}"`
              )
              .join('');
            return `<${tag}${span}>${renderTableCellHtml(cell)}</${tag}>`;
          })
          .join('')}</tr>`
    )
    .join('\n');
  return `<table>${colgroup}\n${body}\n</table>\n\n`;
};

const renderBlock = (node, depth = 0) => {
  const content = (node.content || [])
    .map((child) => renderBlock(child, depth))
    .join('');
  const inline = (node.content || []).map(renderInline).join('');
  switch (node.type) {
    case 'doc':
      return content;
    case 'paragraph':
      return `${inline}\n\n`;
    case 'image':
      return `${renderInline(node)}\n\n`;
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
    case 'table':
      return renderTable(node);
    default:
      return inline || content;
  }
};

export const toMarkdown = (json) => renderBlock(json).trimEnd() + '\n';

const hasTable = (node) =>
  node.type === 'table' || (node.content || []).some(hasTable);

const toPlainText = (node) => {
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  const children = (node.content || []).map(toPlainText);
  if (node.type === 'table') return `${children.join('\n')}\n\n`;
  if (node.type === 'tableRow') return children.join('\t');
  if (node.type === 'tableCell' || node.type === 'tableHeader')
    return children.join(' ').trim();
  if (node.type === 'paragraph' || node.type === 'heading')
    return `${children.join('')}\n\n`;
  return children.join('');
};

const safeFilename = (title) =>
  (title || 'tai-lieu').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim() ||
  'tai-lieu';

const downloadText = (text, filename, type) => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    // Give the browser time to start the download before releasing the URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
};

export const exportDocument = async (editor, title, format) => {
  const filename = safeFilename(title);
  if (!['txt', 'md', 'pdf'].includes(format)) return;

  try {
    if (format === 'txt') {
      const json = editor.getJSON();
      downloadText(
        `${
          hasTable(json)
            ? toPlainText(json).trimEnd()
            : editor.getText({ blockSeparator: '\n' })
        }\n`,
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

    const { default: html2pdf } = await import('html2pdf.js');
    const content = editor.view.dom.cloneNode(true);
    content.querySelectorAll('.sync-editor-page-break').forEach((node) => {
      if (node.dataset.kind !== 'manual') {
        node.remove();
        return;
      }
      const marker = document.createElement('span');
      marker.setAttribute('aria-hidden', 'true');
      marker.style.display = 'block';
      marker.style.breakBefore = 'page';
      marker.style.pageBreakBefore = 'always';
      node.replaceWith(marker);
    });
    content
      .querySelectorAll(
        '.ProseMirror-yjs-cursor, .column-resize-handle, .ProseMirror-gapcursor'
      )
      .forEach((node) => node.remove());
    content
      .querySelectorAll('.selectedCell, .ProseMirror-selectednode')
      .forEach((node) =>
        node.classList.remove('selectedCell', 'ProseMirror-selectednode')
      );
    content.querySelectorAll('.tableWrapper').forEach((wrapper) => {
      wrapper.style.overflow = 'visible';
      wrapper.style.maxWidth = '100%';
    });
    content.querySelectorAll('table').forEach((table) => {
      table.style.width = '100%';
      table.style.minWidth = '0';
      const columns = [...(table.querySelector('colgroup')?.children || [])];
      const widths = columns.map((column) =>
        Number.parseFloat(column.style.width)
      );
      const total = widths.reduce(
        (sum, width) => sum + (Number.isFinite(width) ? width : 0),
        0
      );
      if (total > 0 && widths.every((width) => Number.isFinite(width)))
        columns.forEach((column, index) => {
          column.style.width = `${(widths[index] / total) * 100}%`;
        });
      table.querySelectorAll('th, td').forEach((cell) => {
        cell.style.overflowWrap = 'anywhere';
      });
    });
    Object.assign(content.style, {
      width: '100%',
      minHeight: '0',
      margin: '0',
      padding: '0',
      border: '0',
      borderRadius: '0',
      boxShadow: 'none',
      overflow: 'visible',
    });
    const page = document.createElement('div');
    page.className = 'sync-editor-paper-area sync-export-pdf';
    page.append(content);
    Object.assign(page.style, {
      // html2pdf clones this node into its own container. Keep the source in
      // normal flow so the clone contributes its full height to the capture.
      position: 'relative',
      width: '100%',
      padding: '48px 72px',
      boxSizing: 'border-box',
      background: '#ffffff',
      color: '#1e293b',
    });
    page.style.setProperty('--page-bg', '#ffffff');
    page.style.setProperty('--page-foreground', '#1e293b');
    page.style.setProperty('--page-gap', '#ffffff');
    page.style.setProperty('--muted', '#475569');
    page.style.setProperty('--surface-secondary', '#f1f5f9');
    await html2pdf()
      .set({
        filename: `${filename}.pdf`,
        margin: [10, 0, 10, 0],
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: {
          mode: ['css', 'legacy'],
          avoid: ['h1', 'h2', 'h3', 'tr', 'img'],
        },
      })
      .from(page)
      .save();
  } catch (error) {
    console.error(`Không thể xuất ${format.toUpperCase()}`, error);
    window.alert(`Không thể xuất ${format.toUpperCase()}. Vui lòng thử lại.`);
  }
};
