// The rows "Move this day" takes: each row of a day's own timeline that has a drag
// handle to select it by, from the same rows and drag metadata the timeline uses,
// so moving a day and moving its selected rows move the same things.
//
// A day moves its Activities and Transits and its plan groups (each as one row,
// carrying every plan's entries). Stays are left out: a check-in or check-out is a
// booking's date, and a night's stay isn't "this day's plans". Pick a stay by its own
// handle to move it.
//
// Pure, like the rest of src/model.
import { filterRows } from './filters';
import { containerDragMeta, type ReorderMembers, rowMembersOf } from './reorder';
import type { Day } from './types';

interface SelectableRow {
  dragId: string;
  containerId: string;
  members: ReorderMembers;
  isScenarioGroup: boolean;
}

export function daySelectionRows(day: Day, activeFilterTokens: Set<string>): SelectableRow[] {
  const rows = filterRows(day.rows, day, activeFilterTokens);
  return containerDragMeta(day, rows, null).flatMap((meta) =>
    meta.source && meta.source.kind !== 'stay'
      ? [
          {
            dragId: meta.id,
            containerId: day.date,
            members: rowMembersOf(meta),
            isScenarioGroup: meta.source.kind === 'scenario-group',
          },
        ]
      : [],
  );
}
