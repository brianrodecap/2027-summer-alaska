import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';

import {
  clearDay,
  dismissalKey,
  getDismissed,
  setDismissed,
} from '../../config/dismissedAttention';
import { attentionFor } from '../../model/attention';
import type { Day } from '../../model/types';
import { useTripData } from '../../state/useTripData';
import { useScenarioSelection } from '../../state/useTripSelections';
import { AttentionRow } from './AttentionRow';
import { useAttentionNow } from './useAttentionNow';
import { useDayAlerts } from './useDayAlerts';

// Trip mode's list of what can bite today, under the top card (attentionFor). Only
// today's day has one. A row swiped away stays away on this device; "Show" brings the
// day's back.
export function AttentionList({ day }: { day: Day }) {
  const now = useAttentionNow(day);
  return now === null ? null : <TodayList day={day} now={now} />;
}

function TodayList({ day, now }: { day: Day; now: number }) {
  const { slug } = useTripData();
  const { scenarioPicks } = useScenarioSelection();
  const { alerts } = useDayAlerts(day);
  const items = useMemo(
    () => attentionFor(day, now, new Set(scenarioPicks.keys()), alerts),
    [day, now, scenarioPicks, alerts],
  );
  const [dismissed, setDismissedKeys] = useState(() => getDismissed(slug));
  // The row showing its button, if any.
  const [openKey, setOpenKey] = useState<string | null>(null);
  const keyOf = (itemKey: string) => dismissalKey(day.date, itemKey);
  const shown = items.filter((item) => !dismissed.has(keyOf(item.key)));
  const hidden = items.length - shown.length;
  const keep = (next: Set<string>) => {
    setDismissedKeys(next);
    setDismissed(slug, next);
  };
  if (!items.length) return null;
  return (
    <Stack
      component="section"
      aria-label="Needs attention"
      data-testid="attention-list"
      spacing={0.75}
      sx={{ px: 2, pt: 1.5 }}
    >
      {shown.map((item) => (
        <AttentionRow
          key={item.key}
          item={item}
          open={openKey === item.key}
          onOpenChange={(open) => setOpenKey(open ? item.key : null)}
          onDismiss={() => keep(new Set(dismissed).add(keyOf(item.key)))}
        />
      ))}
      {hidden > 0 && (
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          <Typography variant="caption" color="text.secondary">
            {hidden} dismissed
          </Typography>
          <Button
            size="small"
            sx={{ minWidth: 0 }}
            onClick={() => keep(clearDay(dismissed, day.date))}
          >
            Show
          </Button>
        </Stack>
      )}
    </Stack>
  );
}
