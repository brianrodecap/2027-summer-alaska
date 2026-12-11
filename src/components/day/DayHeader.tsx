import Box from '@mui/material/Box';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { type ReactNode, useState } from 'react';

import { dayClocksOf } from '../../model/dayClocks';
import type { Day } from '../../model/types';
import { renderMaterialIcon } from '../shared/materialIcon';
import { DayTitleField } from './DayTitleField';
import { DayTravel } from './DayTravel';
import { DayWeatherFacts } from './DayWeatherFacts';
import { HeaderFact, HeaderFacts } from './HeaderFact';
import { PickDayButton } from './PickDayButton';
import { useDayHoliday } from './useDayHoliday';
import { useInViewport } from './useInViewport';

// Every clock a day moves through ('MDT → MST'). None on a day on one clock.
// A day the clocks change on with a place whose zone isn't recorded (its times
// read on the trip's clock) is flagged, with re-picking the place as the way to
// record it.
function ClockRow({ day }: { day: Day }) {
  const { names, changes, unzoned } = dayClocksOf(day);
  if (names.length < 2) return null;
  const crosses = changes.size > 0;
  // Only where it matters: on a day the clocks change.
  const unknown = crosses ? unzoned : [];
  const tips = [
    crosses ? 'The clocks change today: times show which clock they are on.' : null,
    unknown.length
      ? `No time zone recorded for ${unknown.join(', ')}: their times read on the clock the trip is on at that time. Re-pick each place in its edit form to record its zone.`
      : null,
  ].filter(Boolean);
  return (
    <HeaderFact label="Clocks" icon="schedule">
      <Tooltip title={tips.join(' ')} enterTouchDelay={0}>
        <span>
          {names.join(' → ')}
          {unknown.length > 0 && (
            <Typography variant="body2" component="div" color="warning.main">
              {renderMaterialIcon('warning', { fontSize: 'inherit' })} A place has no time zone
            </Typography>
          )}
        </span>
      </Tooltip>
    </HeaderFact>
  );
}

// A US public holiday on this day. Nothing while loading, on a non-holiday or
// on a failed lookup.
function HolidayRow({ date, inView }: { date: string; inView: boolean }) {
  const holiday = useDayHoliday(date, inView);
  return (
    holiday && (
      <HeaderFact label="Holiday" icon="celebration">
        {holiday.name}
      </HeaderFact>
    )
  );
}

// Everything in a day's header below its poster. With no poster, the date, title
// and controls come first. Then the facts, each behind its icon. A collapsed day
// keeps only the travel total of them.
export function DayHeader({
  day,
  expanded,
  controls,
  onOpenMap,
}: {
  day: Day;
  expanded: boolean;
  // Null where the poster carries the date, title and controls.
  controls: ReactNode;
  onOpenMap: (day: Day) => void;
}) {
  // One viewport latch for every fact's live lookup.
  const { ref, inView } = useInViewport<HTMLDivElement>();
  // A day that has never been open has no facts to look up yet.
  const [opened, setOpened] = useState(expanded);
  if (expanded && !opened) setOpened(true);
  const looked = inView && opened;
  return (
    <Box ref={ref} sx={{ px: 2, py: 1, borderBottom: 1, borderColor: 'divider' }}>
      {controls && (
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <PickDayButton
              date={day.date}
              variant="caption"
              color="text.secondary"
              // Room for a fingertip, without moving what's around it.
              sx={{ py: 1, my: -1, pr: 2 }}
            >
              {day.dateLabel}
            </PickDayButton>
            <DayTitleField day={day} />
          </Box>
          {controls}
        </Box>
      )}
      {expanded ? null : <DayTravel day={day} onOpenMap={onOpenMap} active={inView} />}
      {/* hidden, not unmounted, so what these resolved survives a collapse */}
      <Box sx={{ display: expanded ? 'block' : 'none' }}>
        <HeaderFacts>
          <ClockRow day={day} />
          <HolidayRow date={day.date} inView={looked} />
        </HeaderFacts>
        <DayWeatherFacts
          day={day}
          inView={looked}
          leading={<DayTravel day={day} onOpenMap={onOpenMap} active={looked} alwaysShown />}
        />
      </Box>
    </Box>
  );
}
