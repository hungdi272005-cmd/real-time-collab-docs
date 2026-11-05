import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { getSchema } = require('@tiptap/core');
const { StarterKit } = require('@tiptap/starter-kit');
const { Underline } = require('@tiptap/extension-underline');
const { Link } = require('@tiptap/extension-link');
const { TextAlign } = require('@tiptap/extension-text-align');

// Keep the persistence schema compatible with the frontend editor's marks/attrs.
export const editorSchema = getSchema([
  StarterKit,
  Underline,
  Link,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
]);
