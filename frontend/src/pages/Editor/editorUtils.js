const allowedProtocols = new Set(['https:', 'http:', 'mailto:']);

export const normalizeLink = (value) => {
  const input = String(value || '').trim();
  if (!input || /[\s\u0000-\u001f\u007f]/.test(input)) return null;
  const candidate = /^[a-z][a-z\d+.-]*:/i.test(input)
    ? input
    : `https://${input}`;
  try {
    const url = new URL(candidate);
    return allowedProtocols.has(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
};

export const countText = (text) => {
  const content = text.trim();
  return {
    words: content ? content.split(/\s+/u).length : 0,
    characters: content.length,
  };
};

// Selection-only transactions keep the same ProseMirror document instance.
// Avoid scanning the entire document just to move the caret or change focus.
export const createDocumentStatsSelector = () => {
  let previousDocument;
  let statistics = { words: 0, characters: 0 };
  return ({ editor }) => {
    if (editor && editor.state.doc !== previousDocument) {
      previousDocument = editor.state.doc;
      statistics = countText(editor.getText({ blockSeparator: ' ' }));
    }
    return statistics;
  };
};
