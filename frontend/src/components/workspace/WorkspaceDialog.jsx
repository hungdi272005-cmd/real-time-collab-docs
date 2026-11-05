import { useEffect, useId, useRef } from 'react';
import './WorkspaceManagement.css';

export default function WorkspaceDialog({ title, busy, onClose, children }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className="wm-dialog"
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {children}
      <button
        className="wm-button"
        type="button"
        disabled={busy}
        onClick={onClose}
      >
        Hủy
      </button>
    </dialog>
  );
}
