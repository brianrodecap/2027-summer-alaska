import Link from '@mui/material/Link';
import { type ReactNode, useState } from 'react';

import { SettingsDialog } from './SettingsDialog';

// Inline text that opens Settings, for a reading that needs something set there
// (an API key). Holds its own dialog, as SettingsButton does.
export function SettingsLink({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Link component="button" variant="body2" onClick={() => setOpen(true)}>
        {children}
      </Link>
      <SettingsDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}
