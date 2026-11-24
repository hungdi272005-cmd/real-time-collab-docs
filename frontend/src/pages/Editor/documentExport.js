import { hydrateImages, parseImageReference } from './documentImageSource.js';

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

export const hasTable = (node) =>
  node.type === 'table' || (node.content || []).some(hasTable);

export const toPlainText = (node) => {
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'image')
    return `[Ảnh: ${node.attrs?.alt || 'không có mô tả'}]\n\n`;
  const children = (node.content || []).map(toPlainText);
  if (node.type === 'table') return `${children.join('\n')}\n\n`;
  if (node.type === 'tableRow') return children.join('\t');
  if (node.type === 'tableCell' || node.type === 'tableHeader')
    return children.join(' ').trim();
  if (node.type === 'paragraph' || node.type === 'heading')
    return `${children.join('')}\n\n`;
  return children.join('');
};

export const safeFilename = (title) =>
  (title || 'tai-lieu').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim() ||
  'tai-lieu';

const hasImage = (node) =>
  node.type === 'image' || (node.content || []).some(hasImage);

export const preparePdfImages = async (content, loadImage) => {
  const images = [...content.querySelectorAll('img')];
  await Promise.all(
    images.map(async (img) => {
      const reference = img.dataset.syncdocImage;
      if (parseImageReference(reference)) {
        img.src = await loadImage(reference);
        if (img.parentElement?.classList.contains('sync-document-image'))
          img.parentElement.dataset.state = 'ready';
      }
      if (img.complete) {
        if (!img.naturalWidth) throw new Error('Ảnh không tải được');
        return;
      }
      await new Promise((resolve, reject) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener(
          'error',
          () => reject(new Error('Ảnh không tải được')),
          {
            once: true,
          }
        );
      });
    })
  );
  return content;
};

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

// Xuất nhiều tab: mỗi tab là một mục có tiêu đề riêng, theo thứ tự tab.
const headingText = (title) =>
  String(title || 'Tab')
    .replace(/\s+/g, ' ')
    .trim() || 'Tab';

// Tên tab là văn bản thuần: thoát ký tự Markdown để tiêu đề không đổi nghĩa.
const escapeMarkdownHeading = (text) =>
  text
    .replace(/[\\`*_[\]<>|~]/g, (character) => `\\${character}`)
    .replace(/^#/, '\\#');

export const toMultiTabMarkdown = (sections) =>
  sections
    .map(
      ({ title, content }) =>
        `# ${escapeMarkdownHeading(headingText(title))}\n\n${toMarkdown(content)}`
    )
    .join('\n');

export const toMultiTabText = (sections) =>
  `${sections
    .map(({ title, content }) => {
      const heading = headingText(title);
      const underline = '='.repeat(Math.max(3, heading.length));
      return `${heading}\n${underline}\n\n${toPlainText(content).trimEnd()}`;
    })
    .join('\n\n\n')}\n`;

// Tên file: tài liệu một tab giữ như cũ; xuất riêng một tab thì kèm tên tab.
export const exportFilename = (documentTitle, { scope, tabTitle, tabCount }) =>
  safeFilename(
    scope === 'tab' && tabCount > 1 && tabTitle
      ? `${documentTitle || 'tai-lieu'} - ${tabTitle}`
      : documentTitle
  );

// Bỏ phần trang trí của trình soạn thảo và đưa bảng về độ rộng trang.
const prepareForPdf = (content) => {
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
  return content;
};

// Tab không đang mở được dựng bằng một trình soạn thảo ẩn có cùng schema.
const renderTabDom = async (content) => {
  const [{ Editor }, { default: StarterKit }, extensions] = await Promise.all([
    import('@tiptap/react'),
    import('@tiptap/starter-kit'),
    import('./editorExtensions'),
  ]);
  const editor = new Editor({
    editable: false,
    content,
    extensions: [
      StarterKit.configure({ history: false }),
      extensions.Underline,
      extensions.Link,
      extensions.TextAlign,
      extensions.TextColor,
      extensions.FontSize,
      extensions.TextHighlight,
      extensions.FontFamily,
      extensions.Subscript,
      extensions.Superscript,
      extensions.ParagraphFormat,
      // Phải có đủ mọi node của schema, nếu không tab có node lạ (ví dụ ảnh)
      // sẽ bị dựng thành trang trống mà không báo lỗi.
      extensions.Image,
      ...extensions.tableExtensions,
    ],
  });
  try {
    return editor.view.dom.cloneNode(true);
  } finally {
    editor.destroy();
  }
};

const pageBreak = () => {
  const marker = document.createElement('span');
  marker.setAttribute('aria-hidden', 'true');
  marker.style.display = 'block';
  marker.style.breakBefore = 'page';
  marker.style.pageBreakBefore = 'always';
  return marker;
};

const savePdf = async (nodes, filename) => {
  const { default: html2pdf } = await import('html2pdf.js');
  const page = document.createElement('div');
  page.className = 'sync-editor-paper-area sync-export-pdf';
  page.append(...nodes);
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
};

// options.scope: 'tab' (tab đang mở, mặc định) hoặc 'all' (mọi tab).
// options.loadTabs: trả về [{ title, content, isCurrent }] theo thứ tự tab.
export const exportDocument = async (editor, title, format, options = {}) => {
  if (!['txt', 'md', 'pdf'].includes(format)) return;
  const scope = options.scope === 'all' ? 'all' : 'tab';
  const filename = exportFilename(title, {
    scope,
    tabTitle: options.tabTitle,
    tabCount: options.tabCount || 1,
  });
  const loadImage =
    options.loadImage ||
    (async (source) => {
      const { imageDataUrl } = await import('../../api/documentImageApi');
      return imageDataUrl(source);
    });

  try {
    if (scope === 'all') {
      // Tab đang mở lấy từ trình soạn thảo: mới hơn bản đã lưu trên server.
      const sections = (await options.loadTabs()).map((section) =>
        section.isCurrent ? { ...section, content: editor.getJSON() } : section
      );
      if (format === 'md') {
        const portable = await Promise.all(
          sections.map(async (section) => ({
            ...section,
            content: await hydrateImages(section.content, loadImage),
          }))
        );
        downloadText(
          toMultiTabMarkdown(portable),
          `${filename}.md`,
          'text/markdown;charset=utf-8'
        );
        return;
      }
      if (format === 'txt') {
        downloadText(
          toMultiTabText(sections),
          `${filename}.txt`,
          'text/plain;charset=utf-8'
        );
        return;
      }
      const nodes = [];
      for (const [index, section] of sections.entries()) {
        if (index > 0) nodes.push(pageBreak());
        const heading = document.createElement('h1');
        heading.className = 'sync-export-tab-title';
        heading.textContent = headingText(section.title);
        nodes.push(
          heading,
          await preparePdfImages(
            prepareForPdf(
              section.isCurrent
                ? editor.view.dom.cloneNode(true)
                : await renderTabDom(
                    await hydrateImages(section.content, loadImage)
                  )
            ),
            loadImage
          )
        );
      }
      await savePdf(nodes, filename);
      return;
    }

    if (format === 'txt') {
      const json = editor.getJSON();
      downloadText(
        `${
          hasTable(json) || hasImage(json)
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
        toMarkdown(await hydrateImages(editor.getJSON(), loadImage)),
        `${filename}.md`,
        'text/markdown;charset=utf-8'
      );
      return;
    }
    await savePdf(
      [
        await preparePdfImages(
          prepareForPdf(editor.view.dom.cloneNode(true)),
          loadImage
        ),
      ],
      filename
    );
  } catch (error) {
    console.error(`Không thể xuất ${format.toUpperCase()}`, error);
    window.alert(`Không thể xuất ${format.toUpperCase()}. Vui lòng thử lại.`);
  }
};
