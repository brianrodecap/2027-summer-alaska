import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useState } from 'react';

import { routeDeletionProblem } from '../../model/editForms';
import { routeTitle, transitRouteLabel } from '../../model/tripModel';
import type { Route } from '../../model/types';
import { useTripData } from '../../state/useTripData';
import { materialIcon } from '../shared/materialIcon';
import type { DriveScope } from './driveScope';
import { PlannerNotices, PlanRoutesDialog } from './RouteAssistantParts';
import { RouteEndsDialog } from './RouteEndsDialog';
import { RouteList } from './RouteList';
import { RouteMapPane } from './RouteMapPane';
import { RouteMenu } from './RouteMenu';
import { RoutePanel } from './RoutePanel';
import type { ProposedDraft } from './useRouteAssistant';
import { useRoutePlanner } from './useRoutePlanner';

const ArrowBackIcon = materialIcon('arrow_back');
const CloseIcon = materialIcon('close');

const SHORT_SCREEN = '@media (max-height: 500px)';

interface RoutesDialogProps {
  routes: Route[];
  onClose: () => void;
  onSave: (route: Route) => void;
  onDelete: (id: string) => void;
  // Set when a Transit opens the planner to choose its drive.
  drive?: DriveScope;
  // Set when the chat assistant opens it on a route it proposes.
  proposed?: ProposedDraft;
}

// routes.json is reference data shared across trips, not scoped to any one
// date — a Transit merely points at one via its own routeId/routeVariant, so
// onSave/onDelete go straight to the caller's own routes collection.
export function RoutesDialog({ open, ...props }: RoutesDialogProps & { open: boolean }) {
  return (
    <Dialog
      open={open}
      onClose={props.onClose}
      fullScreen
      slotProps={{ paper: { sx: { bgcolor: 'background.default' } } }}
    >
      <RoutesPlanner {...props} />
    </Dialog>
  );
}

// Wide, the list, the map and the open route sit side by side. Narrow, the list is one
// page and the open route another, with its map held above its stops.
function RoutesPlanner({ routes, onClose, onSave, onDelete, drive, proposed }: RoutesDialogProps) {
  const wide = useMediaQuery((theme) => theme.breakpoints.up('md'), { noSsr: true });
  const planner = useRoutePlanner({ routes, onSave, drive, proposed, listFollowsMap: wide });
  const { selected, view, current, clear } = planner.selection;
  const [endsOpen, setEndsOpen] = useState<'new' | 'edit' | null>(null);
  const [planning, setPlanning] = useState(false);

  const { data } = useTripData();
  const menu = selected && (
    <RouteMenu
      disabled={planner.editing.pending !== null}
      onReverse={planner.editing.reverse}
      onEdit={() => setEndsOpen('edit')}
      deleteProblem={data && routeDeletionProblem(data, selected._id)}
      onDelete={() => {
        onDelete(selected._id);
        clear();
      }}
    />
  );
  const useVariant = drive && (
    <Button
      variant="contained"
      fullWidth={!wide}
      disabled={!selected || !current}
      onClick={() => {
        if (!selected || !current) return;
        drive.onUse(selected, current.id);
        onClose();
      }}
    >
      Use variant
    </Button>
  );
  const list = (
    <RouteList
      planner={planner}
      onAdd={() => setEndsOpen('new')}
      onPlan={() => setPlanning(true)}
    />
  );
  const map = <RouteMapPane planner={planner} />;
  const panel = (
    <RoutePanel planner={planner} drive={drive} menu={wide ? menu : null} showHero={wide} />
  );
  const title = drive
    ? `Route for ${transitRouteLabel(drive)}`
    : !wide && view
      ? routeTitle(view)
      : 'Route planner';

  return (
    <>
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: 'center', px: 2, py: 0.75, borderBottom: 1, borderColor: 'divider' }}
      >
        {!wide && !drive && selected && (
          <IconButton
            edge="start"
            aria-label="Back to the routes"
            // a change is saved to the open route, so it waits for that
            disabled={planner.editing.pending !== null}
            onClick={clear}
          >
            <ArrowBackIcon />
          </IconButton>
        )}
        <Typography variant="h6" noWrap sx={{ flex: 1, minWidth: 0 }}>
          {title}
        </Typography>
        {!wide && menu}
        {wide && drive ? (
          <>
            <Button onClick={onClose}>Cancel</Button>
            {useVariant}
          </>
        ) : (
          <IconButton edge="end" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        )}
      </Stack>
      {wide ? (
        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            display: 'grid',
            gridTemplateRows: 'minmax(0, 1fr)',
            gridTemplateColumns: {
              md: `${drive ? '' : '270px'} minmax(0, 1fr) 360px`,
              lg: `${drive ? '' : '300px'} minmax(0, 1fr) 400px`,
            },
            '& > :not(:first-of-type)': { borderLeft: '1px solid', borderColor: 'divider' },
          }}
        >
          {!drive && list}
          {map}
          {panel}
        </Box>
      ) : selected || drive ? (
        <>
          <Box
            sx={{
              flex: 1,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              // a phone held sideways has no height to share, so they sit side by side
              [SHORT_SCREEN]: { flexDirection: 'row' },
            }}
          >
            <Box
              sx={{
                height: '32vh',
                minHeight: 210,
                flexShrink: 0,
                [SHORT_SCREEN]: { width: '45%', height: 'auto', minHeight: 0 },
              }}
            >
              {map}
            </Box>
            <Box sx={{ flex: 1, minWidth: 0, minHeight: 0 }}>{panel}</Box>
          </Box>
          {useVariant && (
            <Box sx={{ p: 1.5, borderTop: 1, borderColor: 'divider' }}>{useVariant}</Box>
          )}
        </>
      ) : (
        <>
          <PlannerNotices planner={planner} sx={{ px: 1.5, pt: 1.5 }} />
          <Box sx={{ flex: 1, minHeight: 0 }}>{list}</Box>
        </>
      )}
      {planning && (
        <PlanRoutesDialog onClose={() => setPlanning(false)} onPlan={planner.assistant.plan} />
      )}
      {endsOpen && (
        <RouteEndsDialog
          route={endsOpen === 'edit' ? selected : null}
          onClose={() => setEndsOpen(null)}
          onSave={endsOpen === 'edit' ? planner.editing.setEnds : planner.editing.createRoute}
        />
      )}
    </>
  );
}
