import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import { useTheme } from '@mui/material/styles';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';

import { formatMinutes } from '../../model/formatting';
import type { Coordinates } from '../../model/placeCoordinates';
import {
  doublingBack,
  hasDriveTime,
  variantColor,
  variantPoints,
  variantSummary,
} from '../../model/routePlanner';
import type { Route } from '../../model/types';
import { materialIcon } from '../shared/materialIcon';
import { WarningBadge } from '../shared/WarningBadge';

const AddIcon = materialIcon('add');
const AutoAwesomeIcon = materialIcon('auto_awesome');
const CheckCircleIcon = materialIcon('check_circle');
const VisibilityIcon = materialIcon('visibility');
const VisibilityOffIcon = materialIcon('visibility_off');

// One card per variant to compare them side by side: its kind, how long it takes, how
// much longer than the fastest that is, and its distance. The picked one is outlined in
// its map color with a check. The eye switches a variant's line off the map. The name
// shows only where two variants are the same kind; the picked one's heads its stops.
export function VariantCards({
  route,
  active,
  coords,
  isHidden,
  busy,
  assistantBusy,
  onSelect,
  onToggleHidden,
  onAdd,
  onSuggestScenic,
}: {
  route: Route;
  active: number;
  coords: ReadonlyMap<string, Coordinates>;
  isHidden: (variantId: string) => boolean;
  // While a change to the route is being saved.
  busy: boolean;
  assistantBusy: boolean;
  onSelect: (index: number) => void;
  onToggleHidden: (variantId: string) => void;
  onAdd: () => void;
  onSuggestScenic: () => void;
}) {
  const { palette } = useTheme();
  const summaries = route.variants.map(variantSummary);
  // A variant whose drive has not been looked up has no time to compare.
  const times = route.variants.filter(hasDriveTime).map((v) => variantSummary(v).minutes);
  const fastest = Math.min(...times);
  const tied = times.filter((m) => m === fastest).length > 1;
  return (
    <Box sx={{ display: 'grid', gap: 1 }}>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: `repeat(${Math.max(1, Math.min(2, route.variants.length))}, minmax(0, 1fr))`,
          gap: 1,
        }}
      >
        {route.variants.map((v, i) => {
          const color = variantColor(palette.routeVariants, route.variants, i);
          const { minutes, miles } = summaries[i];
          const timed = hasDriveTime(v);
          const sameKind = route.variants.some((o, k) => k !== i && o.tone === v.tone);
          const selected = i === active;
          const off = isHidden(v.id);
          const backs = doublingBack(variantPoints(route, v, coords)).some(Boolean);
          return (
            <Box
              key={v.id}
              role="button"
              tabIndex={0}
              aria-pressed={selected}
              onClick={() => onSelect(i)}
              onKeyDown={(e) => {
                // a key on the eye button is the button's, not the card's
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect(i);
                }
              }}
              sx={{
                cursor: 'pointer',
                minWidth: 0,
                p: 1.25,
                borderRadius: 2,
                border: 2,
                borderStyle: 'solid',
                borderColor: selected ? color : 'divider',
                bgcolor: 'action.hover',
                opacity: off ? 0.55 : 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 0.25,
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, color }}>
                {selected ? (
                  <CheckCircleIcon sx={{ fontSize: 16 }} />
                ) : (
                  <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: color }} />
                )}
                <Typography
                  variant="caption"
                  sx={{ fontWeight: 700, textTransform: 'capitalize', flex: 1 }}
                >
                  {v.tone}
                </Typography>
                <Tooltip title={off ? 'Show on the map' : 'Hide from the map'}>
                  <IconButton
                    size="small"
                    aria-label={off ? 'Show on the map' : 'Hide from the map'}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleHidden(v.id);
                    }}
                    sx={{ p: 0.25, color: 'text.secondary' }}
                  >
                    {off ? (
                      <VisibilityOffIcon sx={{ fontSize: 18 }} />
                    ) : (
                      <VisibilityIcon sx={{ fontSize: 18 }} />
                    )}
                  </IconButton>
                </Tooltip>
              </Box>
              {sameKind && (
                <Typography variant="caption" noWrap>
                  {v.label || 'Untitled'}
                </Typography>
              )}
              <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.25 }}>
                {timed ? formatMinutes(minutes) : 'No time yet'}
              </Typography>
              <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                <Typography variant="caption" color="text.secondary">
                  {[
                    times.length > 1 &&
                      timed &&
                      (minutes > fastest
                        ? `+${formatMinutes(minutes - fastest)}`
                        : tied
                          ? 'Same time'
                          : 'Fastest'),
                    miles > 0 && `${miles} mi`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Typography>
                {backs && <WarningBadge title="Doubles back" />}
              </Stack>
            </Box>
          );
        })}
      </Box>
      <Stack direction="row" spacing={1}>
        <Button startIcon={<AddIcon />} disabled={busy} onClick={onAdd}>
          Variant
        </Button>
        <Tooltip title="Ask the assistant for a scenic variant">
          <span>
            <Button
              startIcon={<AutoAwesomeIcon />}
              disabled={busy || assistantBusy}
              onClick={onSuggestScenic}
            >
              Suggest scenic
            </Button>
          </span>
        </Tooltip>
      </Stack>
    </Box>
  );
}
