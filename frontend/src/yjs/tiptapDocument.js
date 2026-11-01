import * as Y from 'yjs';
import {
  prosemirrorJSONToYDoc,
  yDocToProsemirrorJSON,
} from 'y-prosemirror';

const YJS_FRAGMENT = 'prosemirror';

export const tiptapJsonToYDoc = (schema, json) => {
  return prosemirrorJSONToYDoc(schema, json, YJS_FRAGMENT);
};

export const yDocToTiptapJson = (ydoc) => {
  return yDocToProsemirrorJSON(ydoc, YJS_FRAGMENT);
};

export const encodeYDoc = (ydoc) => {
  return Y.encodeStateAsUpdate(ydoc);
};

export const restoreYDocFromUpdates = (updates) => {
  const ydoc = new Y.Doc();

  for (const update of updates) {
    Y.applyUpdate(ydoc, update);
  }

  return ydoc;
};