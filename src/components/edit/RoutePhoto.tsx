import Box from '@mui/material/Box';
import type { SxProps, Theme } from '@mui/material/styles';
import { memo } from 'react';

import { firstImage } from '../../model/formatting';
import type { PhotoSize } from '../../model/placePhotos';
import type { Route } from '../../model/types';
import { PosterScene } from '../day/art/PosterScene';
import { useInViewport } from '../day/useInViewport';
import { TripImage } from '../shared/TripImage';

// A route's photo filling its box, or the drive poster's scene when it has none.
export const RoutePhoto = memo(function RoutePhoto({
  route,
  size,
  sx,
}: {
  route: Pick<Route, 'images'> | null;
  size: PhotoSize;
  sx: SxProps<Theme>;
}) {
  const { ref, inView } = useInViewport<HTMLElement>();
  return (
    <Box ref={ref} sx={[{ overflow: 'hidden' }, ...(Array.isArray(sx) ? sx : [sx])]}>
      <TripImage
        image={firstImage(route)}
        enabled={inView}
        size={size}
        loading="lazy"
        fallback={<PosterScene scene="drive" />}
        sx={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }}
      />
    </Box>
  );
});
