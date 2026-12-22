import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import type { SxProps, Theme } from '@mui/material/styles';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';

import { variantStopsLine, variantTotals } from '../../model/routePlanner';
import { DraftCard } from './DraftCard';
import type { RoutePlanner } from './useRoutePlanner';

export function AssistantWorking() {
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', ml: 1 }}>
      <CircularProgress size={14} />
      <Typography variant="caption">Asking the assistant…</Typography>
    </Stack>
  );
}

// The assistant's proposal, to accept or discard, in the part of the panel it is for.
export function AssistantDraft({
  planner: { assistant, editing },
  where,
}: {
  planner: RoutePlanner;
  where: 'stops' | 'top';
}) {
  const { draft } = assistant;
  if (draft?.where !== where) return null;
  return (
    <DraftCard
      busy={editing.pending !== null}
      title={draft.summary}
      summary={
        assistant.draftProblem ??
        `${draft.isNew ? 'New route' : 'Edit route'}: ${draft.route.variants
          .map((v) => `${v.tone} ${variantTotals(v)}`)
          .join(' · ')}`
      }
      onAccept={assistant.draftProblem ? undefined : assistant.accept}
      onDiscard={assistant.discard}
    >
      <Stack spacing={0.5} sx={{ maxHeight: '30vh', overflow: 'auto' }}>
        {draft.route.variants.map((v) => (
          <Typography key={v.id} variant="caption" color="text.secondary">
            <strong>{v.label}:</strong> {variantStopsLine(draft.route, v)}
          </Typography>
        ))}
      </Stack>
    </DraftCard>
  );
}

// What the reader must hear about the last thing they asked for: why it was refused or
// failed, or a route the assistant proposes.
export function PlannerNotices({ planner, sx }: { planner: RoutePlanner; sx?: SxProps<Theme> }) {
  const { editing, assistant } = planner;
  const draft = assistant.draft?.where === 'top';
  if (!editing.problem && !draft) return null;
  return (
    <Stack spacing={1} sx={sx}>
      {editing.problem && (
        <Alert severity="error" onClose={() => editing.setProblem(null)}>
          {editing.problem}
        </Alert>
      )}
      <AssistantDraft planner={planner} where="top" />
    </Stack>
  );
}

// Asks for routes in the reader's own words.
export function PlanRoutesDialog({
  onClose,
  onPlan,
}: {
  onClose: () => void;
  onPlan: (request: string) => void;
}) {
  const [request, setRequest] = useState('');
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Plan routes</DialogTitle>
      <DialogContent>
        <TextField
          autoFocus
          multiline
          minRows={3}
          fullWidth
          margin="dense"
          placeholder="Plan a direct and two scenic routes from Anchorage to Talkeetna"
          value={request}
          onChange={(e) => setRequest(e.target.value)}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={!request.trim()}
          onClick={() => {
            onClose();
            onPlan(request);
          }}
        >
          Plan
        </Button>
      </DialogActions>
    </Dialog>
  );
}
