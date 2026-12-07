import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { type ReactNode, useContext } from 'react';

import { planSummary } from '../../model/planSummary';
import { activeTrackOf } from '../../model/tripModel';
import type { Day, ScenarioTrack } from '../../model/types';
import { useLiveDays } from '../../state/useLiveDays';
import { NotesCluster } from '../shared/Notes';
import { nestedPull } from './dayLayout';
import { DayTimeline } from './DayTimeline';
import { PlanCard } from './PlanCard';
import { TripDayContext } from './tripDayContext';

// A branching day's scenarios each become one card; the cards pick which
// branch's own timeline shows below. In Trip mode the day's PlanStrip offers
// them instead. Each scenario's notes render once at the top of that
// scenario's panel, not repeated per activity. See scenarioGroups.ts for the
// requires resolution this wires up to.
export function ScenarioTabsSection({
  day,
  tracks,
  leadingTravel,
}: {
  day: Day;
  // One scenario group's own tabs (tracksByGroup) — the active one is
  // already marked, upstream (resolveActiveScenarios/layoutDay).
  tracks: ScenarioTrack[];
  // Forwarded to the active track's own nested DayTimeline: see its note there.
  leadingTravel?: ReactNode;
}) {
  const trip = useContext(TripDayContext);
  const { activitiesById, transitsById, staysById } = useLiveDays();

  const activeTrack = activeTrackOf(tracks);
  if (!activeTrack) return null;

  return (
    <Box sx={{ mb: trip ? 0 : 1 }}>
      {!trip && (
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', mb: 1.5 }}>
          {tracks.map((t) => (
            <PlanCard
              key={t.scenario._id}
              track={t}
              summary={planSummary(t.scenario._id, t.members, {
                activities: activitiesById,
                transits: transitsById,
                stays: staysById,
              })}
            />
          ))}
        </Stack>
      )}
      <NotesCluster notes={activeTrack.notes} />
      {/* pulled back toward this section's own line, so each level indents less; its
          drag handles stay to the right of that line */}
      <Box
        sx={(theme) => ({
          mt: trip ? 0 : 1.5,
          ml: trip ? 0 : `calc(-1 * ${nestedPull(theme)})`,
        })}
      >
        <DayTimeline
          day={day}
          rows={activeTrack.rows}
          containerId={`${day.date}::${activeTrack.scenario._id}`}
          scenarioId={activeTrack.scenario._id}
          leadingTravel={leadingTravel}
        />
      </Box>
    </Box>
  );
}
