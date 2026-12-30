import { ROW_BUTTON_CLASS } from "@/lib/form-classes";
import { Switch } from "./toggle";

/** The id of a row's Edit button, for putting the focus back on it when the editor closes. */
export function editButtonId(rowId: string): string {
  return `edit-${rowId}`;
}

/** Edit, on/off and delete for one row of a list. `name` tells the rows apart in the controls' names. */
export function RowActions({ rowId, name, isEnabled, onEdit, onToggle, onDelete }: {
  rowId: string;
  /** Read after a verb, e.g. "schedule 1 for #general". */
  name: string;
  isEnabled: boolean;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center gap-2 shrink-0">
      <button type="button" id={editButtonId(rowId)} aria-label={`Edit ${name}`} onClick={onEdit} className={`${ROW_BUTTON_CLASS} hover:text-dc-accent-text`}>Edit</button>
      <Switch label={`Enable ${name}`} checked={isEnabled} onChange={onToggle} />
      <button type="button" aria-label={`Delete ${name}`} onClick={onDelete} className={`${ROW_BUTTON_CLASS} hover:text-dc-danger-text`}><span aria-hidden className="text-sm">✕</span></button>
    </div>
  );
}
