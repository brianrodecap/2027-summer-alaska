import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import { alpha, useTheme } from '@mui/material/styles';
import { AdvancedMarker, CollisionBehavior, useMap } from '@vis.gl/react-google-maps';
import { type ReactNode, type Ref, useEffect, useState } from 'react';

import type { Coordinates } from '../../model/placeCoordinates';
import { materialIcon } from './materialIcon';
import { VISUALLY_HIDDEN } from './visuallyHidden';

// The pieces the route planner's map and the day map share, so the two look alike.

const AddIcon = materialIcon('add');
const CloseIcon = materialIcon('close');
const FitScreenIcon = materialIcon('fit_screen');
const RemoveIcon = materialIcon('remove');

// Wide enough that the map's tiles keep up with the camera at preview speed.
const PREVIEW_ZOOM = 9;

const RING = 22;

// The height of a callout's pointer, in pixels.
const CALLOUT_ARROW = 8;
// Room a callout keeps from the map's edges when it pans itself into view.
const CALLOUT_MARGIN = 12;

// A ring on a point, in a line's color: filled for an end or the stop a preview is
// at, an open ring for a via. `glyph` is what is inside it. Its name shows beside it
// while the pointer is over it, once it is tapped (when tapping does nothing else),
// and while a preview is stopped there; never otherwise, so rings never crowd out
// each other's names.
export function RingMarker({
  position,
  color,
  glyph,
  name,
  via = false,
  filled = false,
  active = false,
  onClick,
  markerRef,
}: {
  position: Coordinates;
  color: string;
  glyph: string;
  name: string;
  via?: boolean;
  filled?: boolean;
  active?: boolean;
  onClick?: () => void;
  markerRef?: Ref<google.maps.marker.AdvancedMarkerElement>;
}) {
  const { palette } = useTheme();
  const size = via ? 12 : active ? RING + 8 : RING;
  const [hovered, setHovered] = useState(false);
  const [tapped, setTapped] = useState(false);
  const named = name !== '' && (hovered || tapped || active);
  return (
    <AdvancedMarker
      ref={markerRef}
      position={position}
      // Google's own place names give way to a pin rather than sit under it.
      collisionBehavior={CollisionBehavior.REQUIRED_AND_HIDES_OPTIONAL}
      zIndex={named ? 8 : active ? 6 : filled ? 5 : 4}
      onClick={onClick ?? (() => setTapped((t) => !t))}
    >
      {/* a marker sits on its point by its bottom edge; this centers the ring on it */}
      <Box
        // a mouse only: a touch's own tap is what toggles the name
        onPointerEnter={(e) => setHovered(e.pointerType === 'mouse')}
        onPointerLeave={() => setHovered(false)}
        sx={{ position: 'relative', minWidth: size, height: size, transform: 'translateY(50%)' }}
      >
        <Box
          sx={{
            // a ring, widening into a pill for a longer glyph
            minWidth: size,
            height: size,
            borderRadius: `${size / 2}px`,
            px: glyph.length > 2 ? 0.75 : 0,
            whiteSpace: 'nowrap',
            boxSizing: 'border-box',
            display: 'grid',
            placeItems: 'center',
            fontSize: 12,
            fontWeight: 700,
            border: via ? 2 : 3,
            borderStyle: 'solid',
            borderColor: color,
            bgcolor: filled || active ? color : 'background.paper',
            color: filled || active ? palette.getContrastText(color) : 'text.primary',
            boxShadow: active ? `0 0 0 4px ${alpha(color, 0.33)}` : undefined,
            cursor: 'pointer',
          }}
        >
          {via ? null : glyph}
          <span style={VISUALLY_HIDDEN}>{name}</span>
        </Box>
        {named && (
          <Paper
            elevation={3}
            component="span"
            sx={{
              position: 'absolute',
              left: 'calc(100% + 6px)',
              top: '50%',
              transform: 'translateY(-50%)',
              px: 1,
              py: 0.25,
              whiteSpace: 'nowrap',
              fontSize: 13,
              fontWeight: 700,
              pointerEvents: 'none',
            }}
          >
            {glyph ? `${glyph} · ${name}` : name}
          </Paper>
        )}
      </Box>
    </AdvancedMarker>
  );
}

// A small card pinned to a point on the map, pointing down at it, with a close button.
export function MapCallout({
  position,
  onClose,
  children,
}: {
  position: Coordinates;
  onClose: () => void;
  children: ReactNode;
}) {
  const map = useMap();
  const [card, setCard] = useState<HTMLElement | null>(null);
  // Pan just enough to bring the whole card into view, as Google's own popups do:
  // a place clicked near the edge would otherwise open half off the map. Where the
  // point is comes from the map's projection; the card's own box is not placed yet.
  useEffect(() => {
    if (!map || !card) return;
    const fit = () => {
      const projection = map.getProjection();
      const bounds = map.getBounds();
      const zoom = map.getZoom();
      const { offsetWidth: width, offsetHeight: height } = card;
      if (!projection || !bounds || zoom === undefined || width === 0) return false;
      const scale = 2 ** zoom;
      const topLeft = projection.fromLatLngToPoint({
        lat: bounds.getNorthEast().lat(),
        lng: bounds.getSouthWest().lng(),
      });
      const at = projection.fromLatLngToPoint(position);
      if (!topLeft || !at) return false;
      const x = (at.x - topLeft.x) * scale;
      const y = (at.y - topLeft.y) * scale;
      const { clientWidth, clientHeight } = map.getDiv();
      // How far to move the view so [lo, hi] sits inside [m, size - m], the low edge first.
      const reach = (lo: number, hi: number, size: number) => {
        const m = CALLOUT_MARGIN;
        return lo < m ? lo - m : hi > size - m ? Math.min(hi - (size - m), lo - m) : 0;
      };
      const dx = reach(x - width / 2, x + width / 2, clientWidth);
      const dy = reach(y - height, y, clientHeight);
      if (dx || dy) map.panBy(dx, dy);
      return true;
    };
    // The card has no size until the marker has put it on the page: wait for it.
    if (fit()) return;
    const observer = new ResizeObserver(() => {
      if (fit()) observer.disconnect();
    });
    observer.observe(card);
    return () => observer.disconnect();
  }, [map, card, position]);
  return (
    // clickable: otherwise the marker turns pointer events off for its content
    <AdvancedMarker position={position} zIndex={10} clickable>
      {/* a marker sits on its point by its bottom edge: the arrow's tip */}
      <Box ref={setCard} sx={{ pb: `${CALLOUT_ARROW}px` }}>
        <Paper
          elevation={3}
          sx={{
            position: 'relative',
            // the arrow paints over the card's background but under its content
            isolation: 'isolate',
            display: 'flex',
            alignItems: 'center',
            gap: 0.5,
            py: 0.5,
            pl: 2,
            pr: 0.5,
          }}
        >
          {/* a square turned on its corner, half under the card; it inherits the card's
              background, dark mode's lighter overlay included */}
          <Box
            sx={{
              position: 'absolute',
              zIndex: -1,
              left: '50%',
              bottom: 0,
              width: CALLOUT_ARROW * Math.SQRT2,
              height: CALLOUT_ARROW * Math.SQRT2,
              transform: 'translate(-50%, 50%) rotate(45deg)',
              background: 'inherit',
            }}
          />
          {children}
          <IconButton size="small" aria-label="Dismiss" onClick={onClose}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Paper>
      </Box>
    </AdvancedMarker>
  );
}

// Zoom in and out, and frame the whole route again.
export function MapButtons({ fitPoints }: { fitPoints: Coordinates[] }) {
  const map = useMap();
  return (
    <Paper
      elevation={3}
      sx={{
        position: 'absolute',
        right: 12,
        bottom: 32,
        display: 'flex',
        flexDirection: 'column',
        zIndex: 2,
      }}
    >
      <IconButton aria-label="Zoom in" onClick={() => map?.setZoom((map.getZoom() ?? 6) + 1)}>
        <AddIcon />
      </IconButton>
      <IconButton aria-label="Zoom out" onClick={() => map?.setZoom((map.getZoom() ?? 6) - 1)}>
        <RemoveIcon />
      </IconButton>
      <IconButton
        aria-label="Fit the whole route"
        disabled={fitPoints.length < 2}
        onClick={() => {
          const bounds = new google.maps.LatLngBounds();
          fitPoints.forEach((p) => bounds.extend(p));
          map?.fitBounds(bounds, 48);
        }}
      >
        <FitScreenIcon />
      </IconButton>
    </Paper>
  );
}

// The preview's moving dot, with the camera held on it: zoomed in once, then moved
// in the same frame as the dot (not animated toward it, which lags), so the reader
// can still zoom or pan between frames.
export function PreviewMarker({ point }: { point: Coordinates }) {
  const map = useMap();
  const { palette } = useTheme();
  useEffect(() => {
    map?.setZoom(PREVIEW_ZOOM);
  }, [map]);
  useEffect(() => {
    map?.moveCamera({ center: point });
  }, [map, point]);
  return (
    <AdvancedMarker position={point} zIndex={10}>
      <Box
        sx={{
          transform: 'translateY(50%)',
          width: 20,
          height: 20,
          borderRadius: '50%',
          bgcolor: 'primary.main',
          border: `3px solid ${palette.primary.contrastText}`,
          boxShadow: `0 0 0 3px ${palette.primary.dark}`,
        }}
      />
    </AdvancedMarker>
  );
}
