import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

import { pct } from './stripLayout';

// The card Trip mode's day strips sit in, under the poster.
export function StripCard({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <Box sx={{ px: 2, pt: 1.5 }} data-testid={testId}>
      <Box
        sx={{
          bgcolor: 'background.paper',
          borderRadius: 1,
          border: 1,
          borderColor: 'divider',
          px: 1.5,
          pt: 1.5,
          pb: 1,
        }}
      >
        {children}
      </Box>
    </Box>
  );
}

export function Stat({
  value,
  label,
  divided,
}: {
  value: string;
  label: string;
  divided?: boolean;
}) {
  return (
    <Box
      sx={{
        flex: 1,
        textAlign: 'center',
        ...(divided && { borderLeft: 1, borderColor: 'divider' }),
      }}
    >
      <Typography variant="h6" component="div" sx={{ fontWeight: 700 }}>
        {value}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
    </Box>
  );
}

// A bar filled to `progress` (0 to 1) in `color`, with a marker where it stands; null
// when the clock has no say (not today), so the bar is only a picture. Marks (dots)
// go in as children.
export function StripBar({
  progress,
  color,
  label,
  children,
}: {
  progress: number | null;
  color: string;
  label: string;
  children?: ReactNode;
}) {
  return (
    <Box
      role={progress === null ? 'img' : 'progressbar'}
      aria-label={label}
      {...(progress !== null && {
        'aria-valuemin': 0,
        'aria-valuemax': 100,
        'aria-valuenow': Math.round(progress * 100),
      })}
      sx={{
        position: 'relative',
        height: 8,
        mx: 0.75,
        mt: 2,
        mb: 1.25,
        borderRadius: 4,
        bgcolor: 'divider',
      }}
    >
      <Box
        sx={{
          position: 'absolute',
          inset: 0,
          width: pct(progress ?? 0),
          borderRadius: 4,
          bgcolor: color,
        }}
      />
      {children}
      {progress !== null && progress > 0 && progress < 1 && (
        <Box
          sx={{
            position: 'absolute',
            left: pct(progress),
            top: '50%',
            width: 16,
            height: 16,
            ml: -1,
            mt: -1,
            borderRadius: '50%',
            bgcolor: 'primary.main',
            border: 3,
            borderColor: 'background.paper',
          }}
        />
      )}
    </Box>
  );
}
