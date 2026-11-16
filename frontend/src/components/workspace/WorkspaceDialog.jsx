import { useEffect, useId, useRef } from 'react';
import './WorkspaceManagement.css';

export default function WorkspaceDialog({
  title,
  busy,
  onClose,
  children,
  footer,
  className = '',
  description,
}) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className={`wm-dialog ${className}`}
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {description && (
        <p className="wm-dialog-description" id={descriptionId}>
          {description}
        </p>
      )}
      {children}
      {footer ?? (
        <button
          className="wm-button"
          type="button"
          disabled={busy}
          onClick={onClose}
        >
          Hủy
        </button>
      )}
    </dialog>
  );
}
