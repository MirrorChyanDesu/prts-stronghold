// 青逝痕 Tenkinoko 制作
import { useEffect, useRef, type ReactNode, type Ref } from 'react';
import { X } from 'lucide-react';
import { ESCAPE_PRIORITY, useEscapeLayer } from '../shared/escapeStack';

export function DesktopDialog({
  title,
  onClose,
  children,
  open = true,
  contentRef,
  contentClassName,
  dialogClassName,
  escapePriority = ESCAPE_PRIORITY.DIALOG,
}: {
  title: string;
  onClose(): void;
  children: ReactNode;
  open?: boolean;
  contentRef?: Ref<HTMLDivElement>;
  contentClassName?: string;
  dialogClassName?: string;
  escapePriority?: number;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEscapeLayer(open, escapePriority, onClose);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={dialogClassName ? `desktop-dialog ${dialogClassName}` : 'desktop-dialog'}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button type="button" className="d-icon" aria-label="关闭详情" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div ref={contentRef} className={contentClassName ? `d-dialog-content ${contentClassName}` : 'd-dialog-content'}>
        {children}
      </div>
    </dialog>
  );
}
