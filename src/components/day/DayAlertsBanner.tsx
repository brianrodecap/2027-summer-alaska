import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Stack from '@mui/material/Stack';
import { alpha, useTheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useState } from 'react';

import { useHasPassed } from '../../hooks/useNow';
import { alertEndLabel, type NwsAlert } from '../../model/nwsAlerts';
import type { Day } from '../../model/types';
import { severityColor } from './alertColor';
import { useAttentionNow } from './useAttentionNow';
import { useDayAlerts } from './useDayAlerts';

function AlertCard({ alert, date }: { alert: NwsAlert; date: string }) {
  const [expanded, setExpanded] = useState(false);
  const { palette } = useTheme();
  const color = severityColor(alert.severity, palette);
  // An alert loaded earlier goes once its event has ended.
  const ended = useHasPassed((now) => Date.parse(alert.ends) <= now);
  if (ended) return null;
  return (
    <Alert
      icon={<WarningAmberIcon sx={{ color }} />}
      onClick={() => setExpanded((v) => !v)}
      sx={{
        cursor: 'pointer',
        alignItems: 'flex-start',
        bgcolor: alpha(color, 0.16),
        color: 'text.primary',
        borderLeft: 4,
        borderColor: color,
      }}
    >
      <AlertTitle sx={{ color }}>{alert.event}</AlertTitle>
      <Typography variant="body2">
        {alert.headline ?? alert.description}
        {/* a Weather Service headline usually gives the end itself */}
        {!/\buntil\b/i.test(alert.headline ?? '') && ` — until ${alertEndLabel(alert, date)}`}
      </Typography>
      {expanded && (
        <Stack spacing={1} sx={{ mt: 1 }}>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>
            {alert.description}
          </Typography>
          {alert.instruction && (
            <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>
              {alert.instruction}
            </Typography>
          )}
          <Typography variant="caption" color="text.secondary">
            {alert.areaDesc}
          </Typography>
        </Stack>
      )}
    </Alert>
  );
}

// National Weather Service alerts (watches/warnings/advisories) active for
// this day's places — rendered above the header's facts and outside what
// collapsing hides, so a live severe-weather alert stays visible on a collapsed
// day (see DayBlock). Only ever fetches for the day matching the real-world
// today/tomorrow (useDayAlerts); every other day renders nothing, no skeleton
// either, since there's nothing to wait on.
export function DayAlertsBanner({ day }: { day: Day }) {
  // On today's day in Trip mode they are in the list of what can bite instead.
  return useAttentionNow(day) === null ? <Alerts day={day} /> : null;
}

function Alerts({ day }: { day: Day }) {
  const { alerts } = useDayAlerts(day);
  if (!alerts.length) return null;
  return (
    <Stack spacing={1} sx={{ px: 2, pt: 2, '&:empty': { display: 'none' } }}>
      {alerts.map((alert) => (
        <AlertCard key={alert.id} alert={alert} date={day.date} />
      ))}
    </Stack>
  );
}
