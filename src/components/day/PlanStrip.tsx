import Stack from '@mui/material/Stack';

import { planChoices } from '../../model/planChoices';
import type { Day } from '../../model/types';
import { PlanCard } from './PlanCard';

// Trip mode's plan choices for a day, under its poster: one row of cards per
// choice, nested ones after the plan they sit in.
export function PlanStrip({ day }: { day: Day }) {
  const choices = planChoices(day.rows);
  if (!choices.length) return null;
  return (
    <Stack spacing={1} sx={{ px: 2, pt: 1.5 }}>
      {choices.map((group) => (
        <Stack key={group[0].groupKey} direction="row" spacing={1} useFlexGap>
          {group.map((track) => (
            <PlanCard key={track.scenario._id} track={track} />
          ))}
        </Stack>
      ))}
    </Stack>
  );
}
