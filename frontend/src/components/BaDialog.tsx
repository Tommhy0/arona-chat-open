import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

type BaDialogProps = {
  open: boolean;
  title: string;
  subtitle?: string;
  wide?: boolean;
  className?: string;
  closeLabel?: string;
  headerActions?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
};

/**
 * Native <dialog class="ba-theme ba-dialog"> modal obeying ba-frontend-style-next popups.md:
 * - Centered heading with short yellow underline
 * - Borderless navy close cross (>=44x44px hit box)
 * - Fixed header & footer, body-only scrolling
 * - Top-layer stacking compatible with unmodified upstream ba-click-fx popover overlay
 * - Restores focus to the triggering element upon close
 */
export function BaDialog({
  open,
  title,
  subtitle,
  wide = false,
  className = "",
  closeLabel = "关闭弹窗",
  headerActions,
  footer,
  onClose,
  children,
}: BaDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) {
      dialog.showModal();
    }

    const handleCancel = (event: Event) => {
      event.preventDefault();
      onCloseRef.current();
    };

    dialog.addEventListener("cancel", handleCancel);
    return () => {
      dialog.removeEventListener("cancel", handleCancel);
      if (dialog.open) {
        dialog.close();
      }
      const opener = openerRef.current;
      openerRef.current = null;
      if (opener && opener.isConnected) {
        window.requestAnimationFrame(() => opener.focus({ preventScroll: true }));
      }
    };
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <dialog
      ref={dialogRef}
      className={`ba-theme ba-dialog${wide ? " ba-dialog--wide" : ""}${className ? ` ${className}` : ""}`}
      aria-label={title}
      onClick={(event) => {
        if (event.target === dialogRef.current) {
          onClose();
        }
      }}
    >
      <header className="ba-dialog__header">
        <div className="arona-dialog-title-wrap">
          <h2 className="ba-heading">{title}</h2>
          {subtitle ? <p className="arona-dialog-subtitle">{subtitle}</p> : null}
        </div>
        {headerActions ? <div className="arona-dialog-header-actions">{headerActions}</div> : null}
        <button type="button" className="ba-dialog__close" onClick={onClose} aria-label={closeLabel}>
          <i className="ba-icon ba-icon--close" aria-hidden="true" />
        </button>
      </header>
      <div className="ba-dialog__body">{children}</div>
      {footer ? <footer className="ba-dialog__footer">{footer}</footer> : null}
    </dialog>
  );
}

type BaConfirmDialogProps = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
};

export function BaConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "确认",
  cancelLabel = "取消",
  busy = false,
  onConfirm,
  onCancel,
}: BaConfirmDialogProps) {
  return (
    <BaDialog
      open={open}
      title={title}
      closeLabel={`关闭${title}`}
      onClose={onCancel}
      footer={
        <>
          <span className="ba-help" style={{ margin: 0 }}>请确认后继续操作</span>
          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
            <button type="button" className="ba-button ba-button--secondary" disabled={busy} onClick={onCancel}>
              {cancelLabel}
            </button>
            <button
              type="button"
              className={`ba-button ba-button--accent${busy ? " ba-button--loading" : ""}`}
              disabled={busy}
              aria-busy={busy}
              onClick={() => void onConfirm()}
            >
              {confirmLabel}
            </button>
          </div>
        </>
      }
    >
      <p className="arona-confirm-message">{message}</p>
    </BaDialog>
  );
}
