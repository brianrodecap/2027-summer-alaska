import Badge from '@mui/material/Badge';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import { useTheme } from '@mui/material/styles';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { memo } from 'react';

import {
  needsPlaces,
  openingVariantIndex,
  routeDoublesBack,
  type RouteFilter,
  variantColor,
  variantTotals,
} from '../../model/routePlanner';
import { routeTitle } from '../../model/tripModel';
import type { Route } from '../../model/types';
import { materialIcon } from '../shared/materialIcon';
import { useAnchorMenu } from '../shared/useAnchorMenu';
import { WarningBadge } from '../shared/WarningBadge';
import { AssistantWorking } from './RouteAssistantParts';
import { RoutePhoto } from './RoutePhoto';
import type { RoutePlanner } from './useRoutePlanner';

const AddIcon = materialIcon('add');
const AutoAwesomeIcon = materialIcon('auto_awesome');
const FilterListIcon = materialIcon('filter_list');
const SearchIcon = materialIcon('search');

const THUMBNAIL_SX = { width: 64, height: 48, flexShrink: 0, borderRadius: 1 } as const;

const ROUTE_FILTERS: { id: RouteFilter; label: string; tip: string }[] = [
  {
    id: 'needsPlaces',
    label: 'Needs places',
    tip: 'No places between the start and the end on any variant',
  },
  { id: 'hasScenic', label: 'Has scenic', tip: 'Has a variant that is not the direct one' },
  {
    id: 'doublesBack',
    label: 'Doubles back',
    tip: 'A variant has a leg that heads away from where it is going',
  },
];

// The routes to pick from, looking like the day list's own navigator: a photo, the
// two ends and how long the direct drive is.
export function RouteList({
  planner: { selection, filter, assistant, coords },
  onAdd,
  onPlan,
}: {
  planner: RoutePlanner;
  onAdd: () => void;
  onPlan: () => void;
}) {
  const { selectedId, activeVariant, select } = selection;
  const { query, setQuery, filters, toggleFilter, listed } = filter;
  const filterMenu = useAnchorMenu();
  return (
    <Stack sx={{ height: '100%', minHeight: 0 }}>
      <TextField
        placeholder="Search routes"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        size="small"
        sx={{ m: 1.5, '& .MuiOutlinedInput-root': { borderRadius: 8 } }}
        slotProps={{
          htmlInput: { 'aria-label': 'Search routes' },
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" />
              </InputAdornment>
            ),
            endAdornment: (
              <InputAdornment position="end">
                <Tooltip title="Filter routes">
                  <IconButton
                    size="small"
                    edge="end"
                    aria-label="Filter routes"
                    color={filters.size > 0 ? 'primary' : 'default'}
                    onClick={filterMenu.openAt}
                  >
                    <Badge badgeContent={filters.size} color="primary">
                      <FilterListIcon fontSize="small" />
                    </Badge>
                  </IconButton>
                </Tooltip>
              </InputAdornment>
            ),
          },
        }}
      />
      <Menu anchorEl={filterMenu.anchorEl} open={!!filterMenu.anchorEl} onClose={filterMenu.close}>
        {ROUTE_FILTERS.map(({ id, label, tip }) => (
          <Tooltip key={id} title={tip} placement="right">
            <MenuItem dense onClick={() => toggleFilter(id)}>
              <Checkbox size="small" edge="start" checked={filters.has(id)} disableRipple />
              <ListItemText primary={label} />
            </MenuItem>
          </Tooltip>
        ))}
      </Menu>
      <List disablePadding sx={{ flex: 1, overflow: 'auto' }}>
        {listed.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ px: 2, py: 1 }}>
            {query.trim() || filters.size > 0 ? 'No routes match.' : 'No routes in view.'}
          </Typography>
        )}
        {listed.map((route) => (
          <RouteRow
            key={route._id}
            route={route}
            activeVariant={route._id === selectedId ? activeVariant : null}
            coords={coords}
            onSelect={select}
          />
        ))}
      </List>
      {assistant.asking === 'plan' && (
        <Box sx={{ mx: 1.5, mb: 1 }}>
          <AssistantWorking />
        </Box>
      )}
      <Stack
        direction="row"
        sx={{
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 1.5,
          py: 1,
          borderTop: 1,
          borderColor: 'divider',
        }}
      >
        <Button startIcon={<AddIcon />} onClick={onAdd}>
          Route
        </Button>
        <Tooltip title="Plan routes with the assistant">
          <span>
            <IconButton
              aria-label="Plan with AI"
              color="primary"
              disabled={assistant.busy}
              onClick={onPlan}
            >
              <AutoAwesomeIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      </Stack>
    </Stack>
  );
}

// Memoized: a preview re-renders the planner on every frame.
const RouteRow = memo(function RouteRow({
  route,
  activeVariant,
  coords,
  onSelect,
}: {
  route: Route;
  // The variant open on the map, or null when another route is.
  activeVariant: number | null;
  coords: RoutePlanner['coords'];
  onSelect: (routeId: string, variant: number) => void;
}) {
  const { palette } = useTheme();
  const opening = openingVariantIndex(route, null);
  const direct = route.variants[opening];
  return (
    <ListItemButton
      selected={activeVariant !== null}
      onClick={() => onSelect(route._id, opening)}
      sx={{
        gap: 1.5,
        px: 1.5,
        borderLeft: 3,
        borderColor: 'transparent',
        '&.Mui-selected': { borderColor: 'primary.main' },
      }}
    >
      <RoutePhoto route={route} size="card" sx={THUMBNAIL_SX} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
          <Typography variant="body2" noWrap sx={{ fontWeight: 700, minWidth: 0 }}>
            {routeTitle(route)}
          </Typography>
          {needsPlaces(route) && <WarningBadge title="No places on any variant" />}
          {routeDoublesBack(route, coords) && <WarningBadge title="Doubles back" />}
        </Stack>
        <Stack direction="row" sx={{ alignItems: 'center' }}>
          <Typography variant="caption" color="text.secondary" noWrap sx={{ mr: 0.5 }}>
            {direct ? variantTotals(direct) : 'No variants yet'}
          </Typography>
          {route.variants.length > 1 &&
            route.variants.map((v, i) => (
              <Tooltip key={v.id} title={v.label || 'Untitled'}>
                <ButtonBase
                  component="span"
                  aria-label={v.label || 'Untitled'}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect(route._id, i);
                  }}
                  sx={{
                    p: 0.5,
                    borderRadius: 1,
                    bgcolor: i === activeVariant ? 'action.selected' : undefined,
                  }}
                >
                  <Box
                    component="span"
                    sx={{
                      width: 18,
                      height: 4,
                      borderRadius: 2,
                      bgcolor: variantColor(palette.routeVariants, route.variants, i),
                    }}
                  />
                </ButtonBase>
              </Tooltip>
            ))}
        </Stack>
      </Box>
    </ListItemButton>
  );
});
