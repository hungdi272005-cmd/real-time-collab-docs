import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { getSchema } = require('@tiptap/core');
const { StarterKit } = require('@tiptap/starter-kit');
const { Underline } = require('@tiptap/extension-underline');
const { Link } = require('@tiptap/extension-link');
const { TextAlign } = require('@tiptap/extension-text-align');
const { Table } = require('@tiptap/extension-table');
const { TableRow } = require('@tiptap/extension-table-row');
const { TableHeader } = require('@tiptap/extension-table-header');
const { TableCell } = require('@tiptap/extension-table-cell');

// Keep the persistence schema compatible with the frontend editor's nodes,
// marks and attrs.
export const editorSchema = getSchema([
  StarterKit,
  Underline,
  Link,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  Table,
  TableRow,
  TableHeader,
  TableCell,
]);
