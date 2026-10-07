import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import './ui.css';

/**
 * The one modal the whole app shares.
 *
 * Before this existed the "dialog" was a hand-rolled fixed overlay inlined into
 * over a dozen pages:
 *
 *   <div style={{ position:'fixed', inset:0, zIndex:1000, display:'flex',
 *                 alignItems:'center', justifyContent:'center',
 *                 background:'rgba(0,0,0,.6)' }} onClick={...}>...
 *
 * identical except for the z-index, the background opacity and the inner panel.
 * Those copies had three shared defects this component fixes for the pages that
 * adopt it:
 *
 *   1. Clicking INSIDE the dialog bubbled up to the overlay and closed it, so a
 *      person dragging a slider inside the dialog dismissed it. The panel here
 *      always stops propagation; the backdrop (and only the backdrop) closes.
 *   2. No ESC handling and the background kept scrolling behind it.
 *   3. Each page re-typed the same overlay, so a layout or contrast fix had to
 *      be repeated everywhere or most dialogs kept the old broken look.
 *
 * Rendered through a portal onto <body> so no ancestor z-index or overflow rule
 * can clip it, with an animatable role for assistive tech.
 */

export default function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  maxWidth = 520,
  zIndex = 1000,
  closeOnEsc = true,
  bodyScrollLock = true,
  label
}) {
  useEffect(
    () => {
      if (!open || !closeOnEsc) return undefined;
      const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    },
    [open, closeOnEsc, onClose]
  );

  useEffect(
    () => {
      if (!open || !bodyScrollLock) return undefined;
      const prev = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => { document.body.style.overflow = prev; };
    },
    [open, bodyScrollLock]
  );

  if (!open) return null;

  const style = { maxWidth, '--ui-modal-z': zIndex, '--ui-modal-max': `${maxWidth}px` };

  return createPortal(
    <div className="ui-modal-overlay" style={style} onClick={onClose}>
      <div
        className="ui-modal"
        role="dialog"
        aria-modal="true"
        aria-label={label || (typeof title === 'string' ? title : undefined)}
        onClick={(e) => e.stopPropagation()}
      >
        {title != null && (
          <div className="ui-modal-header">
            <div className="ui-modal-title">{title}</div>
            {onClose && (
              <button type="button" className="ui-modal-close" onClick={onClose} aria-label="Close">
                &times;
              </button>
            )}
          </div>
        )}
        <div className="ui-modal-body">{children}</div>
        {footer != null && <div className="ui-modal-footer">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}