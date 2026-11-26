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
  return (
    <Checkbox.Root
      id={id}
      disabled={disabled}
      checked={checked}
      aria-label={ariaLabel}
      onCheckedChange={(val) => onCheckedChange(val === true)}
      className={cn(
        'inline-flex size-4 shrink-0 items-center justify-center rounded border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50',
        checked === true || checked === 'indeterminate'
          ? 'border-blue-600 bg-blue-600 text-white'
          : 'border-slate-300 bg-white hover:border-blue-500'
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
        <Dialog.Overlay className="fixed inset-0 z-40 bg-slate-900/45" />
        <Dialog.Content
          className={cn(
            'fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-slate-200 bg-white shadow-xl focus:outline-none',
            maxWidthClass
          )}
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <div>
              <Dialog.Title className="text-base font-semibold text-slate-900 text-balance">
                {title}
              </Dialog.Title>
              {description && (
                <Dialog.Description className="mt-0.5 text-xs text-slate-500 text-pretty">
                  {description}
                </Dialog.Description>
              )}
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Đóng hộp thoại"
                className="inline-flex size-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-4" />
              </button>
            </Dialog.Close>
          </div>
          <div className="p-5">{children}</div>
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
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-slate-900/45" />
        <AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-slate-200 bg-white p-5 shadow-xl focus:outline-none">
          <AlertDialog.Title className="text-base font-semibold text-slate-900 text-balance">
            {title}
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-sm text-slate-600 text-pretty">
            {description}
          </AlertDialog.Description>
          <div className="mt-5 flex items-center justify-end gap-2.5">
            <AlertDialog.Cancel asChild>
              <button
                type="button"
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <button
                type="button"
                onClick={onConfirm}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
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
          className="z-50 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white shadow-md"
        >
          {content}
          <Tooltip.Arrow className="fill-slate-900" />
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
  const padding = size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-sm';

  if (running) {
    return (
      <button
        type="button"
        onClick={onStop}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-lg bg-red-600 font-medium text-white shadow-xs transition-colors duration-150 hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-1',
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
        'inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 font-medium text-white shadow-xs transition-colors duration-150 hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50',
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
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg"
        >
          <div className="flex items-start gap-2.5 px-3.5 py-3">
            {t.tone === 'success' && <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />}
            {t.tone === 'error' && <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-600" />}
            {t.tone === 'info' && <AlertCircle className="mt-0.5 size-4 shrink-0 text-blue-600" />}
            <p className="flex-1 text-sm font-medium text-slate-800 text-pretty">{t.message}</p>
            <button
              type="button"
              aria-label="Đóng thông báo"
              onClick={() => onDismiss(t.id)}
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="size-3.5" />
            </button>
          </div>
          <div
            className={cn(
              'h-1 w-full',
              t.tone === 'success' && 'bg-emerald-500',
              t.tone === 'error' && 'bg-red-500',
              t.tone === 'info' && 'bg-blue-500'
            )}
          />
        </div>
      ))}
    </div>
  );
}
