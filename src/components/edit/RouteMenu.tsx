import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { useState } from 'react';

import { ConfirmDialog } from '../shared/ConfirmDialog';
import { materialIcon } from '../shared/materialIcon';
import { useAnchorMenu } from '../shared/useAnchorMenu';

const DeleteIcon = materialIcon('delete');
const EditIcon = materialIcon('edit');
const MoreVertIcon = materialIcon('more_vert');
const SwapHorizIcon = materialIcon('swap_horiz');

// What can be done to the open route as a whole.
export function RouteMenu({
  disabled,
  onReverse,
  onEdit,
  onDelete,
  deleteProblem,
}: {
  // While a change to the route is being saved.
  disabled: boolean;
  onReverse: () => void;
  onEdit: () => void;
  onDelete: () => void;
  // Why the route can't be deleted right now, or null.
  deleteProblem: string | null;
}) {
  const { anchorEl, openAt, close, pick } = useAnchorMenu();
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <IconButton aria-label="Route actions" color="inherit" onClick={openAt}>
        <MoreVertIcon />
      </IconButton>
      <Menu anchorEl={anchorEl} open={!!anchorEl} onClose={close}>
        <MenuItem disabled={disabled} onClick={pick(onReverse)}>
          <ListItemIcon>
            <SwapHorizIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Reverse the saved route</ListItemText>
        </MenuItem>
        <MenuItem disabled={disabled} onClick={pick(onEdit)}>
          <ListItemIcon>
            <EditIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Edit start and end</ListItemText>
        </MenuItem>
        <MenuItem disabled={disabled} onClick={pick(() => setConfirming(true))}>
          <ListItemIcon>
            <DeleteIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>Delete route</ListItemText>
        </MenuItem>
      </Menu>
      <ConfirmDialog
        open={confirming}
        title={deleteProblem ? "This route can't be deleted yet" : 'Delete this route?'}
        message={
          deleteProblem ??
          "This can't be undone from the app. It removes the route entirely, including all its variants."
        }
        onCancel={() => setConfirming(false)}
        onConfirm={
          deleteProblem
            ? undefined
            : () => {
                setConfirming(false);
                onDelete();
              }
        }
      />
    </>
  );
}
