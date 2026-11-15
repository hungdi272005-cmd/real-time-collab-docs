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

export const TABLE_LIMITS = { rows: 50, cols: 10 };

// Returns a whole number within 1..max, or null when the input is not one.
export const parseTableSize = (value, max) => {
  const input = String(value ?? '').trim();
  if (!/^\d+$/.test(input)) return null;
  const size = Number(input);
  return size >= 1 && size <= max ? size : null;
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

const PRESENCE_COLORS = ['#2563eb', '#9333ea', '#059669', '#d97706', '#db2777'];

// The login API returns the account id as `id`; `_id` is kept for sessions
// stored before that. The same account always gets the same colour.
export const createPresenceUser = (user) => {
  const id = user?.id || user?._id || null;
  const identity = String(id || user?.email || user?.name || 'user');
  const colorIndex = Array.from(identity).reduce(
    (hash, character) => (hash * 31 + character.charCodeAt(0)) >>> 0,
    0
  );
  return {
    id: id ? String(id) : null,
    name: user?.name || 'Thành viên',
    color: PRESENCE_COLORS[colorIndex % PRESENCE_COLORS.length],
  };
};

// One entry per account: the same person with several tabs or devices open
// counts once. Clients that published no account id are counted per connection.
export const collectParticipants = (awarenessStates) => {
  const participants = new Map();
  awarenessStates.forEach((state, clientId) => {
    if (!state?.user?.name) return;
    const key = state.user.id || `client:${clientId}`;
    if (!participants.has(key))
      participants.set(key, { clientId, ...state.user });
  });
  return Array.from(participants.values());
};
