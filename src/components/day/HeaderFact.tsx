import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type { ReactElement, ReactNode } from 'react';

import { renderMaterialIcon } from '../shared/materialIcon';
import { VISUALLY_HIDDEN } from '../shared/visuallyHidden';

// The facts of a day header: they share a line where they fit and wrap where they
// don't.
export function HeaderFacts({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2, rowGap: 0.5, py: 0.25 }}>
      {children}
    </Box>
  );
}

// One fact of the day header behind its icon. `label` says what the icon stands
// for, to a screen reader.
export function HeaderFact({
  label,
  icon,
  color = 'text.secondary',
  children,
}: {
  label: string;
  // A materialIcon name, or an icon of its own.
  icon: string | ReactElement;
  color?: string;
  children: ReactNode;
}) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.75, minWidth: 0 }}>
      {/* as tall as a line of the text, so it centers on the first one */}
      <Box sx={{ display: 'flex', alignItems: 'center', height: '1.43em', fontSize: '0.875rem' }}>
        {typeof icon === 'string'
          ? renderMaterialIcon(icon, { sx: { color, fontSize: '1.125rem' } })
          : icon}
      </Box>
      <Typography variant="body2" component="div" sx={{ minWidth: 0 }}>
        <span style={VISUALLY_HIDDEN}>{label}: </span>
        {children}
      </Typography>
    </Box>
  );
}
