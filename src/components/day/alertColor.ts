import type { Theme } from '@mui/material/styles';

import type { NwsSeverity } from '../../model/nwsAlerts';
import { AQI_MODERATE_COLOR, CLOUD_COLOR, RAIN_COLOR } from '../../model/weatherColors';

// This site's own theme repurposes MUI Alert's built-in `error` color as the
// "alternate scenario" gold accent (see theme.ts's own note), not danger-red
// — so a genuine severe-weather alert can't just reach for severity="error"
// the way a stock MUI app would, or "Extreme" would render in the same color
// as an unrelated day's backup-plan tab. Extreme/Severe instead read the
// theme's dedicated `conditions.alertExtreme`/`alertSevere` reds (nothing else
// on the site uses them, since no other reading here ever needed to say "this
// can hurt someone"); the rest are fixed, domain-accurate weatherColors.ts
// values: AQI_BANDS' exact amber for Moderate, so amber means "use some
// caution" in the header too, and blue and grey for Minor and Unknown.
export function severityColor(severity: NwsSeverity, palette: Theme['palette']): string {
  switch (severity) {
    case 'Extreme':
      return palette.conditions.alertExtreme;
    case 'Severe':
      return palette.conditions.alertSevere;
    case 'Moderate':
      return AQI_MODERATE_COLOR;
    case 'Minor':
      return RAIN_COLOR;
    case 'Unknown':
      return CLOUD_COLOR;
  }
}
