import { useEffect, useRef } from 'react';
import { bindRemoteKeys, focusSelector } from '../navigation/focus';
import './ConfirmDialog.css';

/** Question over the page. Starts on Cancel, and Back cancels too. */
export default function ConfirmDialog({ title, children, confirmLabel, onConfirm, onCancel }) {
  const rootRef = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => focusSelector('[data-confirm-cancel="true"]', rootRef.current), 40);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    return bindRemoteKeys({
      root: () => rootRef.current,
      onBack: () => onCancel(),
    });
  }, [onCancel]);

  return (
    <div ref={rootRef} className="confirm-overlay" role="dialog" aria-modal="true" aria-label={title}>
      <div className="confirm-card">
        <h2>{title}</h2>
        <p>{children}</p>
        <div className="confirm-actions">
          <button
            type="button"
            className="btn focusable"
            data-focusable="true"
            data-confirm-cancel="true"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn danger focusable"
            data-focusable="true"
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
