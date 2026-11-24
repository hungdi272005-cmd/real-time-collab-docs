import { Extension, Mark, Node, mergeAttributes } from '@tiptap/react';
import { Table, TableView } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableHeader } from '@tiptap/extension-table-header';
import { TableCell } from '@tiptap/extension-table-cell';
import {
  addColumnAfter,
  addColumnBefore,
  columnResizing,
  deleteColumn,
  tableEditing,
} from '@tiptap/pm/tables';
import { yCursorPlugin } from 'y-prosemirror';
import { normalizeLink } from './editorUtils';
import { fetchDocumentImage } from '../../api/documentImageApi';
import { parseImageReference } from './documentImageSource';
import {
  clearColumnWidths,
  createColumnResizePlugin,
} from './tableColumnResize';

const CELL_MIN_WIDTH = 48;

// Node names and attributes match the table nodes in the server's persistence
// schema (backend/src/utils/editorSchema.js).
export const tableExtensions = [
  Table.extend({
    // The stock extension only registers column resizing when the editor is
    // editable at creation, but this editor always starts read-only until the
    // first sync. The plugin itself ignores the mouse while the view is
    // read-only, so it is safe to register unconditionally.
    addCommands() {
      const fitToPage =
        (command) =>
        () =>
        ({ state, dispatch, tr }) => {
          if (!command(state, dispatch)) return false;
          if (dispatch) clearColumnWidths(tr);
          return true;
        };
      return {
        ...this.parent?.(),
        addColumnBefore: fitToPage(addColumnBefore),
        addColumnAfter: fitToPage(addColumnAfter),
        deleteColumn: fitToPage(deleteColumn),
      };
    },
    addProseMirrorPlugins() {
      return [
        createColumnResizePlugin({ minWidth: CELL_MIN_WIDTH }),
        columnResizing({
          handleWidth: 5,
          cellMinWidth: CELL_MIN_WIDTH,
          defaultCellMinWidth: CELL_MIN_WIDTH,
          View: TableView,
          // The table's outer borders stay where they were created.
          lastColumnResizable: false,
        }),
        // Also repairs tables left ragged by concurrent row/column edits.
        tableEditing({ allowTableNodeSelection: false }),
      ];
    },
  }).configure({ resizable: true, cellMinWidth: CELL_MIN_WIDTH }),
  TableRow,
  TableHeader,
  TableCell,
];

export const CollaborationPresence = Extension.create({
  name: 'collaborationPresence',
  addOptions() {
    return { awareness: null };
  },
  addProseMirrorPlugins() {
    return this.options.awareness
      ? [yCursorPlugin(this.options.awareness)]
      : [];
  },
});

export const Underline = Mark.create({
  name: 'underline',
  parseHTML: () => [
    { tag: 'u' },
    {
      style: 'text-decoration',
      consuming: false,
      getAttrs: (value) => (value.includes('underline') ? {} : false),
    },
  ],
  renderHTML: ({ HTMLAttributes }) => ['u', HTMLAttributes, 0],
  addCommands() {
    return {
      toggleUnderline:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
    };
  },
  addKeyboardShortcuts() {
    return { 'Mod-u': () => this.editor.commands.toggleUnderline() };
  },
});

const createScriptMark = (name, tag, oppositeName) =>
  Mark.create({
    name,
    parseHTML: () => [{ tag }],
    renderHTML: ({ HTMLAttributes }) => [tag, HTMLAttributes, 0],
    addCommands() {
      return {
        [`toggle${name[0].toUpperCase()}${name.slice(1)}`]:
          () =>
          ({ commands }) => {
            commands.unsetMark(oppositeName, { extendEmptyMarkRange: true });
            return commands.toggleMark(this.name);
          },
      };
    },
  });

export const Subscript = createScriptMark('subscript', 'sub', 'superscript');
export const Superscript = createScriptMark('superscript', 'sup', 'subscript');

const normalizeImageSource = (value) => {
  if (typeof value !== 'string') return null;
  if (parseImageReference(value)) return value;
  if (/^data:image\/(?:png|jpeg|gif|webp);base64,[\da-z+/=]+$/i.test(value))
    return value.length <= 3_000_000 ? value : null;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
};

export const Image = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes: () => ({
    src: {
      default: null,
      parseHTML: (element) => normalizeImageSource(element.getAttribute('src')),
    },
    alt: {
      default: '',
      parseHTML: (element) => element.getAttribute('alt') || '',
    },
    title: {
      default: null,
      parseHTML: (element) => element.getAttribute('title'),
    },
    width: {
      default: 100,
      parseHTML: (element) => {
        const value = Number.parseInt(element.getAttribute('data-width'), 10);
        return value >= 10 && value <= 100 ? value : 100;
      },
      renderHTML: ({ width }) => {
        const value = Math.min(100, Math.max(10, Number(width) || 100));
        return {
          'data-width': value,
          style: `width: ${value}%; max-width: 100%`,
        };
      },
    },
  }),
  parseHTML: () => [{ tag: 'img[src]' }],
  renderHTML: ({ HTMLAttributes }) => ['img', mergeAttributes(HTMLAttributes)],
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('div');
      dom.className = 'sync-document-image';
      dom.contentEditable = 'false';
      const img = document.createElement('img');
      const status = document.createElement('span');
      status.className = 'sync-document-image-status';
      status.setAttribute('role', 'status');
      dom.append(img, status);
      let source;
      let controller;
      let objectUrl;
      let disposed = false;

      const release = () => {
        controller?.abort();
        controller = undefined;
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = undefined;
      };
      const show = (value) => {
        if (disposed) return;
        dom.dataset.state = value;
        status.textContent =
          value === 'loading'
            ? 'Đang tải ảnh…'
            : value === 'error'
              ? 'Không tải được ảnh. Ảnh có thể đã bị xóa hoặc bạn không còn quyền xem.'
              : '';
      };
      const render = (nextNode) => {
        const { src, alt, width } = nextNode.attrs;
        img.alt = alt || '';
        dom.style.width = `${Math.min(100, Math.max(10, Number(width) || 100))}%`;
        if (src === source) return;
        source = src;
        release();
        img.removeAttribute('src');
        if (!src) return show('error');
        img.dataset.syncdocImage = parseImageReference(src) ? src : '';
        img.onerror = () => show('error');
        if (!parseImageReference(src)) {
          img.src = src;
          show('ready');
          return;
        }
        show('loading');
        const request = new AbortController();
        controller = request;
        void fetchDocumentImage(src, request.signal)
          .then((blob) => {
            if (disposed || request.signal.aborted) return;
            objectUrl = URL.createObjectURL(blob);
            img.src = objectUrl;
            show('ready');
          })
          .catch(() => {
            if (!request.signal.aborted) show('error');
          });
      };
      render(node);
      return {
        dom,
        update: (nextNode) => {
          if (nextNode.type.name !== 'image') return false;
          render(nextNode);
          return true;
        },
        destroy: () => {
          disposed = true;
          release();
        },
      };
    };
  },
  addCommands() {
    return {
      setImage:
        (attributes) =>
        ({ commands }) => {
          const src = normalizeImageSource(attributes.src);
          return src
            ? commands.insertContent({
                type: this.name,
                attrs: { ...attributes, src },
              })
            : false;
        },
      updateImage:
        (attributes) =>
        ({ commands }) => {
          const src = attributes.src
            ? normalizeImageSource(attributes.src)
            : undefined;
          if (attributes.src && !src) return false;
          return commands.updateAttributes(this.name, {
            ...attributes,
            ...(src ? { src } : {}),
          });
        },
    };
  },
});

const safeColor = (value) =>
  typeof value === 'string' && /^#[\da-f]{3,8}$/i.test(value) ? value : null;

export const TextColor = Mark.create({
  name: 'textColor',
  addAttributes: () => ({
    color: {
      default: null,
      parseHTML: (element) => safeColor(element.style.color),
      renderHTML: ({ color }) =>
        safeColor(color) ? { style: `color: ${color}` } : {},
    },
  }),
  parseHTML: () => [{ tag: 'span[style*="color"]' }],
  renderHTML: ({ HTMLAttributes }) => [
    'span',
    mergeAttributes(HTMLAttributes),
    0,
  ],
  addCommands() {
    return {
      setTextColor:
        (color) =>
        ({ commands }) =>
          safeColor(color) && commands.setMark(this.name, { color }),
      unsetTextColor:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name, { extendEmptyMarkRange: true }),
    };
  },
});

export const FontSize = Mark.create({
  name: 'fontSize',
  addAttributes: () => ({
    size: {
      default: null,
      parseHTML: (element) => {
        const match = element.style.fontSize.match(/^(\d+(?:\.\d+)?)px$/);
        return match && Number(match[1]) >= 8 && Number(match[1]) <= 72
          ? `${Number(match[1])}px`
          : null;
      },
      renderHTML: ({ size }) => ({ style: `font-size: ${size || '15px'}` }),
    },
  }),
  parseHTML: () => [{ tag: 'span[style*="font-size"]' }],
  renderHTML: ({ HTMLAttributes }) => [
    'span',
    mergeAttributes(HTMLAttributes),
    0,
  ],
  addCommands() {
    return {
      setFontSize:
        (size) =>
        ({ commands }) => {
          const value = Number.parseInt(size, 10);
          return value >= 8 && value <= 72
            ? commands.setMark(this.name, { size: `${value}px` })
            : false;
        },
      unsetFontSize:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name, { extendEmptyMarkRange: true }),
    };
  },
});

const fontFamilies = [
  'Arial',
  'Georgia',
  'Times New Roman',
  'Verdana',
  'Courier New',
];
const safeFontFamily = (value) =>
  fontFamilies.find(
    (family) =>
      family.toLowerCase() ===
      `${value || ''}`
        .replaceAll('"', '')
        .replaceAll("'", '')
        .split(',')[0]
        .trim()
        .toLowerCase()
  ) || null;

export const FontFamily = Mark.create({
  name: 'fontFamily',
  addAttributes: () => ({
    family: {
      default: null,
      parseHTML: (element) => safeFontFamily(element.style.fontFamily),
      renderHTML: ({ family }) => {
        const safeFamily = safeFontFamily(family);
        return safeFamily ? { style: `font-family: "${safeFamily}"` } : {};
      },
    },
  }),
  parseHTML: () => [{ tag: 'span[style*="font-family"]' }],
  renderHTML: ({ HTMLAttributes }) => [
    'span',
    mergeAttributes(HTMLAttributes),
    0,
  ],
  addCommands() {
    return {
      setFontFamily:
        (family) =>
        ({ commands }) => {
          const safeFamily = safeFontFamily(family);
          return safeFamily
            ? commands.setMark(this.name, { family: safeFamily })
            : false;
        },
      unsetFontFamily:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name, { extendEmptyMarkRange: true }),
    };
  },
});

export const TextHighlight = Mark.create({
  name: 'textHighlight',
  addAttributes: () => ({
    color: {
      default: '#fff2a8',
      parseHTML: (element) =>
        safeColor(element.getAttribute('data-color')) ||
        safeColor(element.style.backgroundColor) ||
        '#fff2a8',
      renderHTML: ({ color }) => ({
        'data-color': safeColor(color) || '#fff2a8',
        style: `background-color: ${safeColor(color) || '#fff2a8'}`,
      }),
    },
  }),
  parseHTML: () => [
    { tag: 'mark' },
    { tag: 'span[style*="background-color"]' },
  ],
  renderHTML: ({ HTMLAttributes }) => [
    'mark',
    mergeAttributes(HTMLAttributes),
    0,
  ],
  addCommands() {
    return {
      setTextHighlight:
        (color) =>
        ({ commands }) =>
          commands.setMark(this.name, { color: safeColor(color) || '#fff2a8' }),
      unsetTextHighlight:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name, { extendEmptyMarkRange: true }),
    };
  },
});

// Attribute names match the link mark in the server's persistence schema.
export const Link = Mark.create({
  name: 'link',
  priority: 1000,
  keepOnSplit: false,
  inclusive: false,
  addAttributes: () => ({
    href: { default: null },
    target: { default: '_blank' },
    rel: { default: 'noopener noreferrer nofollow' },
    class: { default: null },
  }),
  parseHTML: () => [
    {
      tag: 'a[href]',
      getAttrs: (element) =>
        normalizeLink(element.getAttribute('href')) ? null : false,
    },
  ],
  renderHTML: ({ HTMLAttributes }) => [
    'a',
    mergeAttributes(HTMLAttributes, {
      href: normalizeLink(HTMLAttributes.href) || '',
      target: '_blank',
      rel: 'noopener noreferrer nofollow',
    }),
    0,
  ],
  addCommands() {
    return {
      setLink:
        (attributes) =>
        ({ commands }) => {
          const href = normalizeLink(attributes.href);
          return href
            ? commands.setMark(this.name, { ...attributes, href })
            : false;
        },
      unsetLink:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name, { extendEmptyMarkRange: true }),
    };
  },
});

const alignments = ['left', 'center', 'right', 'justify'];
const blockTypes = ['paragraph', 'heading'];

const lineHeights = ['1', '1.15', '1.5', '1.75', '2'];
const paragraphSpacings = ['0', '6', '12', '18', '24'];

const updateSelectedBlocks = ({ state, dispatch }, update) => {
  const tr = state.tr;
  const positions = new Set();
  let changed = false;
  const apply = (node, position) => {
    if (!blockTypes.includes(node.type.name) || positions.has(position)) return;
    positions.add(position);
    const attrs = update(node.attrs);
    if (!attrs) return;
    tr.setNodeMarkup(position, undefined, { ...node.attrs, ...attrs });
    changed = true;
  };

  state.doc.nodesBetween(state.selection.from, state.selection.to, apply);
  if (!changed) {
    const node = state.selection.$from.parent;
    if (blockTypes.includes(node.type.name))
      apply(node, state.selection.$from.before());
  }
  if (changed && dispatch) dispatch(tr);
  return changed;
};

export const ParagraphFormat = Extension.create({
  name: 'paragraphFormat',
  addGlobalAttributes: () => [
    {
      types: blockTypes,
      attributes: {
        lineHeight: {
          default: null,
          parseHTML: (element) =>
            lineHeights.includes(element.style.lineHeight)
              ? element.style.lineHeight
              : null,
          renderHTML: ({ lineHeight }) =>
            lineHeights.includes(lineHeight)
              ? { style: `line-height: ${lineHeight}` }
              : {},
        },
        paragraphSpacing: {
          default: null,
          parseHTML: (element) => {
            const value = element.style.marginBottom.replace('px', '');
            return paragraphSpacings.includes(value) ? value : null;
          },
          renderHTML: ({ paragraphSpacing }) =>
            paragraphSpacings.includes(paragraphSpacing)
              ? { style: `margin-bottom: ${paragraphSpacing}px` }
              : {},
        },
        indentLevel: {
          default: 0,
          parseHTML: (element) => {
            const value = Number(
              element.getAttribute('data-indent-level') || 0
            );
            return Number.isInteger(value)
              ? Math.max(0, Math.min(8, value))
              : 0;
          },
          renderHTML: ({ indentLevel }) => {
            const value = Math.max(0, Math.min(8, Number(indentLevel) || 0));
            return value
              ? {
                  'data-indent-level': value,
                  style: `margin-left: ${value * 32}px`,
                }
              : {};
          },
        },
      },
    },
  ],
  addCommands: () => ({
    setLineHeight: (value) => (props) =>
      lineHeights.includes(String(value)) &&
      updateSelectedBlocks(props, () => ({ lineHeight: String(value) })),
    setParagraphSpacing: (value) => (props) =>
      paragraphSpacings.includes(String(value)) &&
      updateSelectedBlocks(props, () => ({ paragraphSpacing: String(value) })),
    increaseIndent: () => (props) =>
      updateSelectedBlocks(props, (attrs) => ({
        indentLevel: Math.min(8, (Number(attrs.indentLevel) || 0) + 1),
      })),
    decreaseIndent: () => (props) =>
      updateSelectedBlocks(props, (attrs) => ({
        indentLevel: Math.max(0, (Number(attrs.indentLevel) || 0) - 1),
      })),
  }),
});

export const TextAlign = Extension.create({
  name: 'textAlign',
  addGlobalAttributes: () => [
    {
      types: blockTypes,
      attributes: {
        textAlign: {
          default: null,
          parseHTML: (element) =>
            alignments.includes(element.style.textAlign)
              ? element.style.textAlign
              : null,
          renderHTML: ({ textAlign }) =>
            alignments.includes(textAlign)
              ? { style: `text-align: ${textAlign}` }
              : {},
        },
      },
    },
  ],
  addCommands: () => ({
    setTextAlign:
      (alignment) =>
      ({ commands }) =>
        alignments.includes(alignment) &&
        blockTypes
          .map((type) =>
            commands.updateAttributes(type, { textAlign: alignment })
          )
          .every(Boolean),
  }),
});
