import Box from '@mui/material/Box';
import { alpha } from '@mui/material/styles';
import SwipeableDrawer from '@mui/material/SwipeableDrawer';
import type { ReactNode } from 'react';

import { BRAND_CREAM, BRAND_NAVY } from '../../theme';
import { BOTTOM_NAV_CLEARANCE } from '../day/dayLayout';

// The sheet stops above the phone's bottom bar, which stays in view.
const ABOVE_NAV = { bottom: BOTTOM_NAV_CLEARANCE };

// A phone's navy sheet that rises from behind the bottom bar, closed by a tap
// outside it or a swipe down. Its content mounts afresh on each opening.
export function BottomSheet({
  open,
  label,
  onClose,
  children,
}: {
  open: boolean;
  label: string;
  onClose: () => void;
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
      // Under the bottom bar, so the sheet slides out from behind it.
      sx={{ ...ABOVE_NAV, zIndex: (theme) => theme.zIndex.appBar - 1 }}
      slotProps={{
        backdrop: { sx: ABOVE_NAV },
        paper: {
          'aria-label': label,
          role: 'dialog',
          sx: {
            ...ABOVE_NAV,
            maxHeight: '85dvh',
            bgcolor: BRAND_NAVY,
            backgroundImage: 'none',
            color: BRAND_CREAM,
            borderTopLeftRadius: (theme) => theme.shape.borderRadius,
            borderTopRightRadius: (theme) => theme.shape.borderRadius,
            pt: 1.25,
            pb: 1.5,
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
