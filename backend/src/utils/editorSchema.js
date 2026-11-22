import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { getSchema, Mark, Node, Extension } = require('@tiptap/core');
const { StarterKit } = require('@tiptap/starter-kit');
const { Underline } = require('@tiptap/extension-underline');
const { Link } = require('@tiptap/extension-link');
const { TextAlign } = require('@tiptap/extension-text-align');
const { Table } = require('@tiptap/extension-table');
const { TableRow } = require('@tiptap/extension-table-row');
const { TableHeader } = require('@tiptap/extension-table-header');
const { TableCell } = require('@tiptap/extension-table-cell');

const TextColor = Mark.create({
  name: 'textColor',
  addAttributes: () => ({ color: { default: null } }),
});
const FontSize = Mark.create({
  name: 'fontSize',
  addAttributes: () => ({ size: { default: null } }),
});
const FontFamily = Mark.create({
  name: 'fontFamily',
  addAttributes: () => ({ family: { default: null } }),
});
const TextHighlight = Mark.create({
  name: 'textHighlight',
  addAttributes: () => ({ color: { default: '#fff2a8' } }),
});

const Subscript = Mark.create({ name: 'subscript' });
const Superscript = Mark.create({ name: 'superscript' });
const Image = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes: () => ({
    src: { default: null },
    alt: { default: '' },
    title: { default: null },
    width: { default: 100 },
  }),
});

const ParagraphFormat = Extension.create({
  name: 'paragraphFormat',
  addGlobalAttributes: () => [
    {
      types: ['paragraph', 'heading'],
      attributes: {
        lineHeight: { default: null },
        paragraphSpacing: { default: null },
        indentLevel: { default: 0 },
      },
    },
  ],
});

// Keep the persistence schema compatible with the frontend editor's nodes,
// marks and attrs.
export const editorSchema = getSchema([
  StarterKit,
  Underline,
  Link,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  TextColor,
  FontSize,
  FontFamily,
  TextHighlight,
  Subscript,
  Superscript,
  Image,
  ParagraphFormat,
  Table,
  TableRow,
  TableHeader,
  TableCell,
]);
