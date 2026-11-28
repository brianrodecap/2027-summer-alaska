import Box from '@mui/material/Box';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';

import { dayClocksOf } from '../../model/dayClocks';
import { portCallRows } from '../../model/entityDetails';
import { portCallsOn } from '../../model/tripModel';
import type { Day } from '../../model/types';
import { renderMaterialIcon } from '../shared/materialIcon';
import { DayTitleField } from './DayTitleField';
import { DayTravelRow } from './DayTravelRow';
import { DayWeatherRows } from './DayWeatherRows';
import { HeaderRow } from './HeaderRow';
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
    <HeaderRow label="Clocks">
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
    </HeaderRow>
  );
}

// A US public holiday on this day. Nothing while loading, on a non-holiday or
// on a failed lookup.
function HolidayRow({ date, inView }: { date: string; inView: boolean }) {
  const holiday = useDayHoliday(date, inView);
  return holiday && <HeaderRow label="Holiday">{holiday.name}</HeaderRow>;
}

// Everything in a day's sticky header but its menu: the date and title (the day
// poster carries them when it's shown), then the labelled rows. The rows down to
// the ship's hours stay in view with the day collapsed; travel, weather and sun
// are hidden, not unmounted, so what they resolved survives a collapse.
export function DayHeader({
  day,
  expanded,
  poster,
  onOpenMap,
}: {
  day: Day;
  expanded: boolean;
  poster: boolean;
  onOpenMap: (day: Day) => void;
}) {
  // One viewport latch for every row's live lookup.
  const { ref, inView } = useInViewport<HTMLDivElement>();
  return (
    <Box ref={ref} sx={{ flex: 1, minWidth: 0 }}>
      {!poster && (
        <>
          <Typography variant="caption" color="text.secondary">
            {day.dateLabel}
          </Typography>
          <DayTitleField day={day} expanded={expanded} />
        </>
      )}
      <ClockRow day={day} />
      <HolidayRow date={day.date} inView={inView} />
      {portCallRows(portCallsOn(day.stays, day.date), day.date, day.title).map(
        ({ key, label, text }) => (
          <HeaderRow key={key} label={label}>
            {text}
          </HeaderRow>
        ),
      )}
      <Box sx={{ display: expanded ? 'block' : 'none' }}>
        <DayTravelRow day={day} onOpenMap={onOpenMap} inView={inView} />
        <DayWeatherRows day={day} inView={inView} />
      </Box>
    </Box>
  );
}
