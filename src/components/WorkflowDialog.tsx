import type { ReactNode, Ref } from 'react';
import { Icon } from './icons';
import './workflow-dialog.css';

interface Props {
  ref: Ref<HTMLDialogElement>;
  className: string;
  title: string;
  hint: string;
  closeLabel: string;
  dismiss: () => void;
  onClose?: () => void;
  busy?: boolean;
  children: ReactNode;
}

export function WorkflowDialog({ ref, className, title, hint, closeLabel, dismiss, onClose, busy, children }: Props) {
  return <dialog ref={ref} className={`cc-modal cc-workflow-dialog ${className}`} aria-label={title} onClose={onClose}
    onCancel={event => { event.preventDefault(); dismiss(); }}
    onClick={event => {
      // A native dialog also receives backdrop clicks. Keep clicks inside its border local.
      if (event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dismiss();
    }}
    onPointerDown={event => event.stopPropagation()}
    onKeyDown={event => {
      event.stopPropagation();
      // Keep Tab inside the dialog. A keydown on the document would trigger the editor’s Ask AI shortcut.
      if (event.key !== 'Tab' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const fields = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
        'button:enabled, input:enabled, textarea:enabled, select:enabled, a[href], [tabindex]',
      )).filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length);
      const first = fields[0];
      const last = fields.at(-1);
      if (!first || !last || event.target === event.currentTarget || event.target === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }}
    onPaste={event => event.stopPropagation()}
    onDrop={event => { event.stopPropagation(); event.preventDefault(); }}>
    <header>
      <div><strong>{title}</strong><span>{hint}</span></div>
      <button type="button" aria-label={closeLabel} disabled={busy} onClick={dismiss}><Icon name="x" size={18} /></button>
    </header>
    {children}
  </dialog>;
}
