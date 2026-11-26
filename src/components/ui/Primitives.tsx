import React from 'react';
import * as Checkbox from '@radix-ui/react-checkbox';
import * as Dialog from '@radix-ui/react-dialog';
import * as AlertDialog from '@radix-ui/react-alert-dialog';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Check, CheckCircle2, Minus, PlayCircle, X, XCircle, AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface AppCheckboxProps {
  checked: boolean | 'indeterminate';
  onCheckedChange: (checked: boolean) => void;
  ariaLabel: string;
  id?: string;
  disabled?: boolean;
}

export function AppCheckbox({
  checked,
  onCheckedChange,
  ariaLabel,
  id,
  disabled,
}: AppCheckboxProps) {
  const active = checked === true || checked === 'indeterminate';
  return (
    <Checkbox.Root
      id={id}
      disabled={disabled}
      checked={checked}
      aria-label={ariaLabel}
      onCheckedChange={(val) => onCheckedChange(val === true)}
      className={cn(
        'inline-flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50',
        active
          ? 'border-[var(--accent)] bg-[var(--accent)] text-white shadow-xs'
          : 'border-[var(--line)] bg-[rgb(var(--g)/0.65)] hover:border-[var(--accent)]'
      )}
    >
      <Checkbox.Indicator className="flex items-center justify-center">
        {checked === 'indeterminate' ? (
          <Minus className="size-3 stroke-[3]" />
        ) : (
          <Check className="size-3 stroke-[3]" />
        )}
      </Checkbox.Indicator>
    </Checkbox.Root>
  );
}

export interface AppDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export function AppDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  maxWidthClass = 'max-w-lg',
}: AppDialogProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[4px]" />
        <Dialog.Content
          className={cn(
            'lg-dialog sg-glass-root fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 focus:outline-none',
            maxWidthClass
          )}
        >
          <div className="flex items-center justify-between border-b border-[var(--line)] px-6 py-4">
            <div>
              <Dialog.Title className="text-base font-bold tracking-tight text-[var(--text)] text-balance">
                {title}
              </Dialog.Title>
              {description && (
                <Dialog.Description className="mt-0.5 text-xs text-[var(--muted)] text-pretty">
                  {description}
                </Dialog.Description>
              )}
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Đóng hộp thoại"
                className="lg-btn inline-flex size-8 items-center justify-center text-[var(--muted)] hover:text-[var(--text)]"
              >
                <X className="size-4" />
              </button>
            </Dialog.Close>
          </div>
          <div className="p-6">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export interface ConfirmAlertDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void;
}

export function ConfirmAlertDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Xóa',
  onConfirm,
}: ConfirmAlertDialogProps) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[4px]" />
        <AlertDialog.Content className="lg-dialog fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 p-6 focus:outline-none">
          <AlertDialog.Title className="text-base font-bold tracking-tight text-[var(--text)] text-balance">
            {title}
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-sm text-[var(--muted)] text-pretty">
            {description}
          </AlertDialog.Description>
          <div className="mt-6 flex items-center justify-end gap-2.5">
            <AlertDialog.Cancel asChild>
              <button type="button" className="lg-btn px-4 py-2 text-sm font-semibold">
                Hủy
              </button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <button
                type="button"
                onClick={onConfirm}
                className="lg-btn-danger px-4 py-2 text-sm font-semibold"
              >
                {confirmLabel}
              </button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

export function AppTooltip({
  content,
  children,
}: {
  content: string;
  children: React.ReactNode;
}) {
  return (
    <Tooltip.Root delayDuration={200}>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          sideOffset={6}
          className="lg-surface z-50 rounded-xl px-3 py-1.5 text-xs font-semibold text-[var(--text)]"
        >
          {content}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export interface StartStopButtonProps {
  running: boolean;
  onStart: () => void;
  onStop: () => void;
  disabled?: boolean;
  startLabel?: string;
  stopLabel?: string;
  size?: 'sm' | 'md';
}

export function StartStopButton({
  running,
  onStart,
  onStop,
  disabled,
  startLabel = 'Bắt đầu',
  stopLabel = 'Dừng lại',
  size = 'md',
}: StartStopButtonProps) {
  const padding = size === 'sm' ? 'px-3.5 py-1.5 text-xs' : 'px-4 py-2 text-sm';

  if (running) {
    return (
      <button
        type="button"
        onClick={onStop}
        className={cn(
          'lg-btn-danger inline-flex items-center gap-1.5 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-1',
          padding
        )}
      >
        <XCircle className="size-4" />
        <span>{stopLabel}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onStart}
      className={cn(
        'lg-btn-ok inline-flex items-center gap-1.5 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50',
        padding
      )}
    >
      <PlayCircle className="size-4" />
      <span>{startLabel}</span>
    </button>
  );
}

export interface ToastItem {
  id: string;
  message: string;
  tone: 'success' | 'error' | 'info';
}

export function ActionToastStack({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2.5"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="lg-surface pointer-events-auto overflow-hidden rounded-2xl"
        >
          <div className="flex items-start gap-2.5 px-4 py-3">
            {t.tone === 'success' && (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[var(--ok)]" />
            )}
            {t.tone === 'error' && (
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--danger)]" />
            )}
            {t.tone === 'info' && (
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" />
            )}
            <p className="flex-1 text-sm font-medium text-[var(--text)] text-pretty">
              {t.message}
            </p>
            <button
              type="button"
              aria-label="Đóng thông báo"
              onClick={() => onDismiss(t.id)}
              className="text-[var(--faint)] hover:text-[var(--text)]"
            >
              <X className="size-3.5" />
            </button>
          </div>
          <div
            className={cn(
              'h-1 w-full',
              t.tone === 'success' && 'bg-emerald-500',
              t.tone === 'error' && 'bg-red-500',
              t.tone === 'info' && 'bg-[var(--accent)]'
            )}
          />
        </div>
      ))}
    </div>
  );
}
