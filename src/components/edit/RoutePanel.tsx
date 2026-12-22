import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Collapse from '@mui/material/Collapse';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import { useTheme } from '@mui/material/styles';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { type ReactNode, useState } from 'react';

import { arrivalMinutes, doublingBack, variantColor } from '../../model/routePlanner';
import { DEFAULT_ROUTE_TONE, routeTitle, transitRouteLabel } from '../../model/tripModel';
import type { Route } from '../../model/types';
import { POSTER_CONTROL_BG, POSTER_CREAM, POSTER_FADE } from '../day/art/posterColors';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { materialIcon } from '../shared/materialIcon';
import { useAnchorMenu } from '../shared/useAnchorMenu';
import { DraftCard } from './DraftCard';
import type { DriveScope } from './driveScope';
import { ExampleDeparture } from './ExampleDeparture';
import { AssistantDraft, AssistantWorking, PlannerNotices } from './RouteAssistantParts';
import { RoutePhoto } from './RoutePhoto';
import { StopList } from './StopList';
import type { RoutePlanner } from './useRoutePlanner';
import { VariantCards } from './VariantCards';
import { VariantEditor } from './VariantEditor';

const AutoAwesomeIcon = materialIcon('auto_awesome');
const AutoFixHighIcon = materialIcon('auto_fix_high');
const EditIcon = materialIcon('edit');
const SwapHorizIcon = materialIcon('swap_horiz');

// The open route: its photo and name, its variants to compare, and the picked one's stops.
export function RoutePanel({
  planner,
  drive,
  menu,
  showHero,
}: {
  planner: RoutePlanner;
  drive: DriveScope | undefined;
  menu: ReactNode;
  // Whether the photo and name head the panel, where the page's own bar doesn't name the route.
  showHero: boolean;
}) {
  const { shown, view, flip } = planner.selection;
  return (
    <Box sx={{ height: '100%', minHeight: 0, overflow: 'auto' }}>
      {showHero && (
        <RouteHero
          route={view}
          title={view ? routeTitle(view) : drive ? transitRouteLabel(drive) : 'Pick a route'}
          caption={
            view
              ? view.images[0]?.caption
              : drive
                ? undefined
                : 'Choose one in the list or on the map.'
          }
          menu={menu}
        />
      )}
      <Stack spacing={1.5} sx={{ p: 2 }}>
        <PlannerNotices
          planner={planner}
          // in view wherever the reader has scrolled to, over the stops' own markers
          sx={{ position: 'sticky', top: 8, zIndex: 2, bgcolor: 'background.default' }}
        />
        {flip && (
          <Tooltip title="The saved route runs the other way and isn't changed.">
            <Chip
              size="small"
              icon={<SwapHorizIcon />}
              label="Driven in reverse"
              sx={{ alignSelf: 'flex-start' }}
            />
          </Tooltip>
        )}
        {view && <OpenRoute planner={planner} view={view} />}
        {!view && drive && shown.length === 0 && <NewDriveRoute planner={planner} drive={drive} />}
        {!view && drive && shown.length > 0 && (
          <Typography variant="body2" color="text.secondary">
            Select a route on the map.
          </Typography>
        )}
      </Stack>
    </Box>
  );
}

const HERO_PHOTO_SX = { position: 'absolute', inset: 0 } as const;

// The band across the top, like a day's poster but with the route's own photo.
function RouteHero({
  route,
  title,
  caption,
  menu,
}: {
  route: Route | null;
  title: string;
  caption?: string | null;
  menu: ReactNode;
}) {
  return (
    <Box sx={{ position: 'relative', height: 150, color: POSTER_CREAM }}>
      <RoutePhoto route={route} size="panel" sx={HERO_PHOTO_SX} />
      {menu && (
        <Box
          sx={{
            position: 'absolute',
            top: 8,
            right: 8,
            zIndex: 1,
            borderRadius: 6,
            bgcolor: POSTER_CONTROL_BG,
          }}
        >
          {menu}
        </Box>
      )}
      <Box
        sx={{
          position: 'absolute',
          inset: 'auto 0 0',
          px: 2,
          pt: 4,
          pb: 1.25,
          background: POSTER_FADE,
        }}
      >
        <Typography variant="h6" sx={{ lineHeight: 1.25 }}>
          {title}
        </Typography>
        {caption && (
          <Typography variant="caption" component="p" noWrap>
            {caption}
          </Typography>
        )}
      </Box>
    </Box>
  );
}

// A drive between two places no route joins yet.
function NewDriveRoute({
  planner: { assistant, editing },
  drive,
}: {
  planner: RoutePlanner;
  drive: DriveScope;
}) {
  return (
    <>
      <Typography variant="body2" color="text.secondary">
        No route between these places yet.
      </Typography>
      <Button
        variant="outlined"
        disabled={editing.creating}
        onClick={() => editing.createRoute(drive.from, drive.to)}
      >
        Create route
      </Button>
      <Button
        variant="outlined"
        startIcon={<AutoAwesomeIcon />}
        disabled={assistant.busy}
        onClick={() =>
          assistant.plan(
            `a direct and a scenic route from ${drive.from.label} to ${drive.to.label}`,
          )
        }
      >
        Plan with AI
      </Button>
      {assistant.asking === 'plan' && <AssistantWorking />}
    </>
  );
}

function OpenRoute({ planner, view }: { planner: RoutePlanner; view: Route }) {
  const { selection, editing, assistant, preview, points, optimized, clock } = planner;
  const { activeVariant, key, current } = selection;
  const { pending } = editing;
  const busy = pending !== null;
  const { palette } = useTheme();
  // The variant whose name and kind are open to edit; picking another closes it.
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const suggestMenu = useAnchorMenu();
  const addVariant = async () => {
    const added = await editing.addVariant();
    if (added !== null) setRenaming(`${view._id}:${added}`);
  };
  const cards = (
    <VariantCards
      route={view}
      active={activeVariant}
      coords={planner.coords}
      isHidden={planner.isHidden}
      busy={busy}
      assistantBusy={assistant.busy}
      onSelect={(index) => {
        setRenaming(null);
        selection.setVariant(index);
      }}
      onToggleHidden={planner.toggleHidden}
      onAdd={addVariant}
      onSuggestScenic={() => assistant.suggest('scenic')}
    />
  );
  if (!current) return cards;

  const color = variantColor(palette.routeVariants, view.variants, activeVariant);
  const places = pending ?? current.places;
  const arrivals = arrivalMinutes({ places, finalTravel: current.finalTravel });
  const editingName = renaming === key;
  return (
    <>
      {cards}
      {assistant.asking === 'scenic' && <AssistantWorking />}
      <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1 }}>
        <Stack direction="row" spacing={0.25} sx={{ alignItems: 'center' }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, flex: 1, lineHeight: 1.3 }}>
            {current.label || 'Untitled'}
          </Typography>
          <Tooltip title="Edit the variant's name and kind">
            <IconButton
              size="small"
              aria-label="Edit variant"
              aria-expanded={editingName}
              color={editingName ? 'primary' : 'default'}
              onClick={() => setRenaming(editingName ? null : key)}
            >
              <EditIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Ask the assistant for stops">
            <span>
              <IconButton
                size="small"
                aria-label="Suggest stops"
                disabled={assistant.busy || busy}
                onClick={suggestMenu.openAt}
              >
                <AutoAwesomeIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title="Reorder the stops to make the drive shorter">
            <span>
              <IconButton
                size="small"
                aria-label="Optimize order"
                disabled={!planner.resolved || current.places.length < 2 || busy}
                onClick={planner.optimize}
              >
                <AutoFixHighIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </Stack>
        <Menu
          anchorEl={suggestMenu.anchorEl}
          open={!!suggestMenu.anchorEl}
          onClose={suggestMenu.close}
        >
          <MenuItem onClick={suggestMenu.pick(() => assistant.suggest('waypoints'))}>
            Suggest waypoints
          </MenuItem>
          <MenuItem
            disabled={current.tone === DEFAULT_ROUTE_TONE}
            onClick={suggestMenu.pick(() => assistant.suggest('vias'))}
          >
            Suggest vias
          </MenuItem>
        </Menu>
        <Collapse in={editingName} unmountOnExit>
          <Box sx={{ pt: 1.5, pb: 0.5 }}>
            <VariantEditor
              variant={current}
              color={color}
              directElsewhere={view.variants.some(
                (v, i) => i !== activeVariant && v.tone === DEFAULT_ROUTE_TONE,
              )}
              onlyVariant={view.variants.length < 2}
              disabled={busy}
              onChange={editing.editVariant}
              onRemove={() => setConfirmRemoval(true)}
            />
          </Box>
        </Collapse>
      </Box>
      {assistant.asking === 'stops' && <AssistantWorking />}
      <AssistantDraft planner={planner} where="stops" />
      {optimized && (
        <DraftCard
          busy={busy}
          title="Optimized order"
          summary={
            optimized.savedMiles > 0
              ? `About ${optimized.savedMiles} mi shorter as the crow flies`
              : 'This is already the shortest order.'
          }
          onAccept={
            optimized.savedMiles > 0
              ? () => {
                  editing.commitOrder(optimized.order);
                  planner.dropOptimized();
                }
              : undefined
          }
          onDiscard={planner.dropOptimized}
        />
      )}
      <StopList
        places={places}
        from={view.from.label}
        to={view.to.label}
        finalTravel={current.finalTravel}
        backs={busy ? [] : doublingBack(points)}
        clocks={{
          start: (
            <ExampleDeparture
              clock={clock(0)}
              departure={planner.departure}
              onChange={planner.setDeparture}
            />
          ),
          places: arrivals.places.map(clock),
          end: clock(arrivals.end),
        }}
        disabled={busy}
        viaAllowed={current.tone !== DEFAULT_ROUTE_TONE}
        activeStop={busy ? null : preview.stop}
        color={color}
        onMove={editing.move}
        onEdit={editing.editStop}
        onRemove={editing.removeStop}
        onAdd={editing.addStop}
      />
      <ConfirmDialog
        open={confirmRemoval}
        title="Remove this variant?"
        message="This removes the variant and all its stops from the route. A drive that follows it goes back to the direct variant."
        confirmLabel="Remove"
        onCancel={() => setConfirmRemoval(false)}
        onConfirm={() => {
          setConfirmRemoval(false);
          setRenaming(null);
          editing.removeVariant();
        }}
      />
    </>
  );
}
