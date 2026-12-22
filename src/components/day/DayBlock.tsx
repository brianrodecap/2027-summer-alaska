import AddIcon from '@mui/icons-material/Add';
import NoteAddIcon from '@mui/icons-material/NoteAdd';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Collapse from '@mui/material/Collapse';
import { memo, useContext, useState } from 'react';

import type { Day } from '../../model/types';
import { useNoteEdit } from '../../state/useNoteEdit';
import { usePhone } from '../../state/usePhone';
import { DEFAULT_NOTE_KIND } from '../shared/noteKind';
import { NotesCluster } from '../shared/Notes';
import { AttentionList } from './AttentionList';
import { CruiseStrip } from './CruiseStrip';
import { DayAlertsBanner } from './DayAlertsBanner';
import { DayControls } from './DayControls';
import { DayHeader } from './DayHeader';
import { DAY_SCROLL_GAP, dayElementId } from './dayLayout';
import { DayPoster, type PosterOptions } from './DayPoster';
import { DayStrip } from './DayStrip';
import { DayTimeline } from './DayTimeline';
import { DriveStrip } from './DriveStrip';
import { GlanceCard } from './GlanceCard';
import { PlanStrip } from './PlanStrip';
import { TripDayContext } from './tripDayContext';
import { useAppBarHeight } from './useAppBarHeight';

// One of the two buttons under a day's timeline — lets a day that's
// missing something (a meal, a leg of a drive, a place to sleep, a
// weather-branch) grow a new entry right where it belongs, instead of only
// ever editing what's already there. Launches the guided AddEventWizard
// directly rather than a menu of entity kinds — "what are you adding?" is
// the wizard's own first question now, not something this button has to
// ask up front.
function AddToDayButton({ day, onAdd }: { day: Day; onAdd: (day: Day) => void }) {
  return (
    <Button
      startIcon={<AddIcon />}
      onClick={() => onAdd(day)}
      data-testid={`add-to-day-${day.date}`}
    >
      Add to this day
    </Button>
  );
}

// The other button under a day's timeline — a day-level note concerns the
// whole date (concerns: [{ date }]) rather than any one Stay/Transit/
// Activity row — see tripModel's notesForDay and NotesCluster's rendering
// of day.notes above the timeline.
function AddNoteButton({ date, dateLabel }: { date: string; dateLabel: string }) {
  const { openNoteCreate } = useNoteEdit();
  return (
    <Button
      startIcon={<NoteAddIcon />}
      onClick={() => openNoteCreate({ date }, DEFAULT_NOTE_KIND)}
      aria-label={`Add a note for ${dateLabel}`}
      data-testid={`add-note-${date}`}
    >
      Add note
    </Button>
  );
}

// One block per Day: its header (poster, weather alerts and facts), then notes,
// the timeline and the add buttons. Once the header has scrolled away, the day's
// pinned strip takes its place until the next day. In the list of all days, only
// the arrow collapses one; its alerts stay, as a park-closure warning has to.
//
// Memoized: DaysView holds several bits of dialog-open state (the map
// dialog, scroll elevation) that change on nearly every tap. Without memo, each of those
// unrelated state changes would re-render every one of the ~28 unvirtualized
// day blocks and everything under them, not just the one row that was
// actually clicked.
export const DayBlock = memo(function DayBlock({
  day,
  onOpenMap,
  onAddEvent,
  poster,
  named = false,
}: {
  day: Day;
  onOpenMap: (day: Day) => void;
  onAddEvent: (day: Day) => void;
  // Shows the day's poster above it.
  poster?: PosterOptions;
  // The URL's day: the one the reader came to see.
  named?: boolean;
}) {
  const trip = useContext(TripDayContext);
  // Plan on a phone opens with its days folded, to be read as a list of them, all
  // but the one the URL names.
  const phone = usePhone();
  const appBar = useAppBarHeight();
  // Null until the reader folds or opens the day.
  const [open, setExpanded] = useState<boolean | null>(null);
  // The wide layout shows one day at a time, under its poster: nothing to collapse.
  const collapsible = !poster;
  // A day the URL has named stays open when it names another: folding it then would
  // move the list under the reader.
  if (phone && named && open === null) setExpanded(true);
  const expanded = !collapsible || (open ?? (!phone || named));
  // State, not refs: the pinned strip watches both once they're on the page.
  const [block, setBlock] = useState<HTMLElement | null>(null);
  const [header, setHeader] = useState<HTMLDivElement | null>(null);

  const controls = (
    <DayControls
      day={day}
      expanded={expanded}
      onToggle={collapsible ? () => setExpanded(!expanded) : undefined}
    />
  );
  // Collapsed from the strip, the day shrinks away above the reader: bring it back,
  // with focus on its own arrow, since the strip's goes with the strip.
  const collapseFromStrip = () => {
    setExpanded(false);
    block?.scrollIntoView();
    header?.querySelector<HTMLElement>('[data-day-toggle]')?.focus({ preventScroll: true });
  };

  return (
    <Box
      component="section"
      ref={setBlock}
      id={dayElementId(day.date)}
      sx={{
        position: 'relative',
        scrollMarginTop: `calc(${appBar} + ${DAY_SCROLL_GAP})`,
      }}
    >
      {expanded && (
        <DayStrip
          day={day}
          block={block}
          header={header}
          onCollapse={collapsible ? collapseFromStrip : undefined}
          onOpenMap={onOpenMap}
          poster={poster}
        />
      )}
      <div ref={setHeader}>
        {poster && <DayPoster day={day} tripStart={poster.tripStart} controls={controls} />}
        {trip && day.kind === 'drive' && <DriveStrip day={day} />}
        {trip && <CruiseStrip day={day} />}
        {trip && <GlanceCard day={day} />}
        {trip && <AttentionList day={day} />}
        {trip && <PlanStrip day={day} />}
        <DayAlertsBanner day={day} />
        <DayHeader
          day={day}
          expanded={expanded}
          controls={poster ? null : controls}
          onOpenMap={onOpenMap}
        />
      </div>
      <Collapse in={expanded} unmountOnExit data-day-body>
        <Box sx={{ px: 2, pt: 1, pb: 2 }}>
          <NotesCluster notes={day.notes} />
          <DayTimeline day={day} rows={day.rows} containerId={day.date} />
        </Box>
        {!trip && (
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, p: 1 }}>
            <AddNoteButton date={day.date} dateLabel={day.dateLabel} />
            <AddToDayButton day={day} onAdd={onAddEvent} />
          </Box>
        )}
      </Collapse>
    </Box>
  );
});
