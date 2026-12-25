import Box from '@mui/material/Box';
import { alpha } from '@mui/material/styles';
import SwipeableDrawer from '@mui/material/SwipeableDrawer';
import type { ReactNode } from 'react';

import { BRAND_CREAM, BRAND_NAVY } from '../../theme';
import { BOTTOM_NAV_CLEARANCE } from '../day/dayLayout';

// A navy sheet that rises from the foot of the screen, closed by a tap outside it or
// a swipe down. Its content mounts afresh on each opening.
export function BottomSheet({
  open,
  label,
  onClose,
  onExited,
  children,
}: {
  open: boolean;
  label: string;
  onClose: () => void;
  // Runs once the sheet is gone and focus is back where it was.
  onExited?: () => void;
  children: ReactNode;
}) {
  return (
    <SwipeableDrawer
      anchor="bottom"
      open={open}
      onOpen={() => {}}
      onClose={onClose}
      disableSwipeToOpen
      ModalProps={{ keepMounted: false }}
      // On a phone under the floating bottom bar, which stays in view over the sheet's
      // foot; on a wider screen over the page, as any modal is.
      sx={(theme) => ({
        zIndex: { xs: theme.zIndex.appBar - 1, sm: theme.zIndex.modal },
      })}
      slotProps={{
        transition: { onExited },
        paper: {
          'aria-label': label,
          role: 'dialog',
          sx: {
            maxHeight: '85dvh',
            maxWidth: { sm: 720 },
            mx: { sm: 'auto' },
            bgcolor: BRAND_NAVY,
            backgroundImage: 'none',
            color: BRAND_CREAM,
            borderTopLeftRadius: (theme) => theme.shape.borderRadius,
            borderTopRightRadius: (theme) => theme.shape.borderRadius,
            pt: 1.25,
            // Keeps the sheet's last row clear of the bar, or from sm up the screen's foot.
            pb: {
              xs: BOTTOM_NAV_CLEARANCE,
              sm: 'calc(12px + env(safe-area-inset-bottom))',
            },
          },
        },
      }}
    >
      <Box
        aria-hidden
        sx={{
          flexShrink: 0,
          width: 36,
          height: 4,
          borderRadius: 2,
          bgcolor: alpha(BRAND_CREAM, 0.4),
          mx: 'auto',
          mb: 1.5,
        }}
      />
      {children}
    </SwipeableDrawer>
  );
}
