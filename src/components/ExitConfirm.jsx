import ConfirmDialog from './ConfirmDialog';

export default function ExitConfirm({ onConfirm, onCancel }) {
  return (
    <ConfirmDialog title="Exit HomeTV?" confirmLabel="Exit" onConfirm={onConfirm} onCancel={onCancel}>
      Are you sure you want to close the app?
    </ConfirmDialog>
  );
}
