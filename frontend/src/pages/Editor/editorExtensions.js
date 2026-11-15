import { Extension, Mark, mergeAttributes } from '@tiptap/react';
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
