import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';

import { hasGoogleApiKey } from '../../config/apiKeys';
import type { Place, Route } from '../../model/types';
import { PlacePickerField } from './PlacePickerField';

// Where a route starts and ends, for a new one or, given `route`, that one. Everything
// else about it is edited in the planner.
export function RouteEndsDialog({
  route,
  onClose,
  onSave,
}: {
  route: Route | null;
  onClose: () => void;
  onSave: (from: Place, to: Place) => void;
}) {
  const [from, setFrom] = useState<Place | null>(route?.from ?? null);
  const [to, setTo] = useState<Place | null>(route?.to ?? null);
  // Drive times need both places' ids. Only a route already made can be a loop: a new
  // one has no stops yet to loop through.
  const ready =
    !!from?.id &&
    !!to?.id &&
    !!from.label.trim() &&
    !!to.label.trim() &&
    (!!route || from.id !== to.id);
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{route ? 'Edit start and end' : 'New route'}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <PlacePickerField label="From" place={from} onChange={setFrom} />
          <PlacePickerField label="To" place={to} onChange={setTo} />
          {!hasGoogleApiKey() && (
            <Typography variant="caption" color="text.secondary">
              Searching for a place needs a Google key, added in Settings.
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={!ready}
          onClick={() => {
            if (from && to) onSave(from, to);
            onClose();
          }}
        >
          {route ? 'Save' : 'Create route'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
