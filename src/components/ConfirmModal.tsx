import type { ReactNode } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { Button, Modal } from '@/src/components/ui';

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  description,
  details,
  confirmLabel,
  cancelLabel,
  loading = false,
  confirmDisabled = false,
  showTrashIcon = true,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  details?: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  loading?: boolean;
  confirmDisabled?: boolean;
  showTrashIcon?: boolean;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="space-y-4">
        <p className="text-sm text-[#475467] dark:text-[#CBD5E1]">{description}</p>
        {details}
        <div className="flex items-center justify-end gap-2 border-t border-[#E4E7EC] pt-3 dark:border-[#1E293B]">
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant="danger"
            size="sm"
            disabled={loading || confirmDisabled}
            onClick={onConfirm}
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              showTrashIcon && <Trash2 className="h-3.5 w-3.5" />
            )}
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
