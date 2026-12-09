import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Typography from '@mui/material/Typography';
import { useContext } from 'react';

import { POSTER_GOLD } from '../day/art/posterColors';
import { renderMaterialIcon } from '../shared/materialIcon';
import { MoreSheetContext } from './moreSheetContext';

// One line of the More sheet. Picking it closes the sheet.
export function MoreRow({
  icon,
  label,
  note,
  onClick,
}: {
  icon: string;
  label: string;
  note?: string;
  onClick: () => void;
}) {
  const { close } = useContext(MoreSheetContext);
  const pick = () => {
    close();
    onClick();
  };
  return (
    <ListItemButton
      onClick={pick}
      // A row a page added is outside the sheet in React's tree, so the sheet's own
      // Escape never hears it.
      onKeyDown={(e) => e.key === 'Escape' && close()}
      sx={{ flexGrow: 0, minHeight: 48, px: 2.5 }}
    >
      <ListItemIcon sx={{ color: POSTER_GOLD, minWidth: 44 }}>
        {renderMaterialIcon(icon)}
      </ListItemIcon>
      <ListItemText primary={label} />
      {note && (
        <Typography component="span" variant="caption" sx={{ opacity: 0.7 }}>
          {note}
        </Typography>
      )}
    </ListItemButton>
  );
}
