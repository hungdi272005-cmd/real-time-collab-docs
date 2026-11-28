import * as Y from 'yjs';
import {
  absolutePositionToRelativePosition,
  ySyncPluginKey,
  yUndoPluginKey,
} from 'y-prosemirror';
import { Fragment, Slice } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { resolveCommentAnchor } from './commentAnchors.js';

// Văn bản thuần của một khoảng: đoạn cách nhau bằng dòng trống, xuống dòng
// mềm (hardBreak) thành '\n', ảnh/đối tượng khác bị bỏ qua.
export const readRangeText = (doc, from, to) =>
  doc.textBetween(from, to, '\n\n', (leaf) =>
    leaf.type.name === 'hardBreak' ? '\n' : ''
  );

// Dấu vân tay gồm cả cấu trúc và định dạng: người khác chỉ in đậm hay đổi
// kiểu đoạn cũng bị coi là đã sửa, không bị ghi đè âm thầm.
const fingerprint = (doc, from, to) =>
  JSON.stringify(doc.slice(from, to).toJSON());

const isTableNode = (node) => Boolean(node.type.spec.tableRole);

// Lý do không được thay thế trực tiếp (vẫn được sao chép/chèn), hoặc null.
export const replaceBlocker = (doc, from, to) => {
  let reason = null;
  doc.nodesBetween(from, to, (node, pos) => {
    if (reason) return false;
    if (isTableNode(node) && !(pos < from && pos + node.nodeSize > to)) {
      reason =
        'Đoạn chọn trải qua nhiều ô bảng nên không thể thay thế trực tiếp; hãy chèn hoặc sao chép kết quả.';
      return false;
    }
    if (node.isLeaf && !node.isText && node.type.name !== 'hardBreak') {
      reason =
        'Đoạn chọn có ảnh hoặc đối tượng không phải chữ, thay thế sẽ làm mất chúng; hãy chèn hoặc sao chép kết quả.';
      return false;
    }
    return true;
  });
  return reason;
};

const relative = (sync, pos) =>
  Y.relativePositionToJSON(
    absolutePositionToRelativePosition(pos, sync.type, sync.binding.mapping)
  );

const snapshotOf = (editor, sync, from, to) => {
  const { doc } = editor.state;
  return {
    text: readRangeText(doc, from, to),
    fingerprint: fingerprint(doc, from, to),
    anchor: { from: relative(sync, from), to: relative(sync, to) },
    replaceBlocker: replaceBlocker(doc, from, to),
  };
};

// Editor chỉ xem (viewer) không cập nhật selection của ProseMirror khi bôi
// đen, nên ưu tiên đọc vùng chọn của trình duyệt nếu nó nằm trong editor.
const selectedRange = (editor) => {
  let { from, to } = editor.state.selection;
  const selection =
    typeof window === 'undefined' ? null : window.getSelection?.();
  const dom = editor.view?.dom;
  if (dom && selection?.rangeCount && !selection.isCollapsed) {
    const range = selection.getRangeAt(0);
    if (dom.contains(range.commonAncestorContainer)) {
      try {
        from = editor.view.posAtDOM(range.startContainer, range.startOffset);
        to = editor.view.posAtDOM(range.endContainer, range.endOffset);
      } catch {
        // Giữ selection của ProseMirror nếu không ánh xạ được vị trí DOM.
      }
    }
  }
  return { from: Math.min(from, to), to: Math.max(from, to) };
};

/**
 * Chụp đoạn đang chọn để gửi AI. Mốc lưu bằng vị trí tương đối của Yjs nên
 * vẫn theo đúng đoạn văn khi người khác sửa phía trước nó.
 */
export const captureAiSelection = (editor, { maxChars }) => {
  const sync = ySyncPluginKey.getState(editor.state);
  if (!sync?.binding)
    return { error: 'Tài liệu chưa đồng bộ xong, hãy thử lại sau giây lát.' };
  const { from, to } = selectedRange(editor);
  const snapshot = from < to ? snapshotOf(editor, sync, from, to) : null;
  if (!snapshot?.text.trim())
    return { error: 'Hãy bôi đen một đoạn văn bản trong tài liệu trước.' };
  if (snapshot.text.length > maxChars)
    return {
      error: `Đoạn chọn dài ${snapshot.text.length} ký tự, vượt giới hạn ${maxChars}. Hãy chọn đoạn ngắn hơn.`,
    };
  return { snapshot };
};

/**
 * So đoạn văn hiện tại với lúc gửi AI.
 * - ok: còn nguyên, được phép thay thế.
 * - changed: đã bị sửa (nội dung hoặc định dạng); phải kiểm tra lại.
 * - missing: đã bị xóa hoặc chưa đồng bộ.
 */
export const checkAiSelection = (editor, snapshot) => {
  const range = snapshot ? resolveCommentAnchor(editor, snapshot.anchor) : null;
  if (!range) return { status: 'missing', range: null, currentText: '' };
  const { doc } = editor.state;
  const currentText = readRangeText(doc, range.from, range.to);
  return {
    status:
      fingerprint(doc, range.from, range.to) === snapshot.fingerprint
        ? 'ok'
        : 'changed',
    range,
    currentText,
  };
};

// Lấy lại đoạn văn hiện tại tại mốc cũ để gửi lại AI sau khi đã bị sửa.
export const recaptureAiSelection = (editor, snapshot, options) => {
  const sync = ySyncPluginKey.getState(editor.state);
  const range = resolveCommentAnchor(editor, snapshot?.anchor);
  if (!sync?.binding || !range)
    return { error: 'Đoạn văn gốc đã bị xóa. Hãy chọn đoạn khác.' };
  const next = snapshotOf(editor, sync, range.from, range.to);
  if (!next.text.trim())
    return { error: 'Đoạn văn gốc đã bị xóa. Hãy chọn đoạn khác.' };
  if (next.text.length > options.maxChars)
    return {
      error: `Đoạn văn hiện dài ${next.text.length} ký tự, vượt giới hạn ${options.maxChars}.`,
    };
  return { snapshot: next };
};

// Định dạng chung của toàn bộ chữ trong khoảng (ví dụ cả đoạn in đậm thì kết
// quả cũng in đậm). Định dạng chỉ có ở một phần sẽ không được giữ.
const sharedMarks = (doc, from, to) => {
  let marks = null;
  doc.nodesBetween(from, to, (node) => {
    if (!node.isText) return true;
    marks = marks
      ? marks.filter((mark) => mark.isInSet(node.marks))
      : node.marks;
    return false;
  });
  return marks || [];
};

// Kết quả AI luôn là văn bản thuần: tạo node chữ, không bao giờ phân tích
// HTML/Markdown, nên nội dung AI không thể chèn thẻ hay thuộc tính lạ.
const paragraphsFor = (schema, text, marks) => {
  const hardBreak = schema.nodes.hardBreak;
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((block) => block.replace(/^\n+|\n+$/g, ''))
    .filter((block) => block.trim())
    .map((block) => {
      const inline = [];
      block.split('\n').forEach((line, index) => {
        if (index > 0)
          inline.push(hardBreak ? hardBreak.create() : schema.text(' '));
        if (line) inline.push(schema.text(line, marks));
      });
      return schema.nodes.paragraph.create(null, inline);
    });
};

/**
 * Tạo transaction áp dụng kết quả. `replace` thay đúng khoảng [from, to];
 * `insert` thêm đoạn mới ngay sau khối chứa cuối đoạn chọn. Trả null nếu
 * không áp dụng được ở vị trí đó.
 */
export const buildAiTransaction = (state, range, text, mode) => {
  const { schema, doc } = state;
  const marks =
    mode === 'replace' ? sharedMarks(doc, range.from, range.to) : [];
  const paragraphs = paragraphsFor(schema, text, marks);
  if (!paragraphs.length) return null;
  const tr = state.tr;
  try {
    if (mode === 'replace') {
      const slice =
        paragraphs.length === 1
          ? new Slice(paragraphs[0].content, 0, 0)
          : new Slice(Fragment.from(paragraphs), 1, 1);
      tr.replaceRange(range.from, range.to, slice);
      const end = tr.mapping.map(range.to, 1);
      tr.setSelection(TextSelection.create(tr.doc, range.from, end));
    } else {
      const $to = doc.resolve(range.to);
      const depth = $to.parent.isTextblock ? $to.depth : $to.depth + 1;
      const pos = depth > 0 ? $to.after(depth) : range.to;
      tr.insert(pos, Fragment.from(paragraphs));
      const inserted = Fragment.from(paragraphs).size;
      tr.setSelection(
        TextSelection.create(tr.doc, pos + 1, pos + inserted - 1)
      );
    }
  } catch {
    return null;
  }
  return tr.docChanged ? tr.scrollIntoView() : null;
};

/**
 * Kiểm tra lại rồi áp dụng ngay trong cùng một lượt chạy, nên không có thay
 * đổi nào của người khác chen vào giữa lúc kiểm tra và lúc ghi. Ghi qua view
 * của editor để y-prosemirror đồng bộ cho mọi người và Ctrl+Z hoàn tác được.
 */
export const applyAiResult = (editor, snapshot, text, mode) => {
  if (!editor.isEditable) return { status: 'readonly' };
  const check = checkAiSelection(editor, snapshot);
  if (check.status === 'missing') return { status: 'missing' };
  if (mode === 'replace') {
    if (check.status !== 'ok') return { status: 'changed' };
    if (snapshot.replaceBlocker) return { status: 'blocked' };
  }
  const tr = buildAiTransaction(editor.state, check.range, text, mode);
  if (!tr) return { status: 'failed' };
  // Tách thành một bước hoàn tác riêng, không gộp với lần gõ phím ngay trước.
  const undoManager = yUndoPluginKey.getState(editor.state)?.undoManager;
  undoManager?.stopCapturing();
  editor.view.dispatch(tr);
  undoManager?.stopCapturing();
  return { status: 'applied' };
};
