import { Extension, Mark, mergeAttributes } from '@tiptap/react';
import { yCursorPlugin } from 'y-prosemirror';
import { normalizeLink } from './editorUtils';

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
