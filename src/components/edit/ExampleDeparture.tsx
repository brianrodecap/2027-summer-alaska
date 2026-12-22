import ButtonBase from '@mui/material/ButtonBase';
import Popover from '@mui/material/Popover';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

import { fromTimeInput, toTimeInput } from '../../model/routePlanner';
import { useAnchorMenu } from '../shared/useAnchorMenu';
import { TimeStringField } from './DateTimeFieldPair';

// When the drive leaves in this example, tapped to try another time.
export function ExampleDeparture({
  clock,
  departure,
  onChange,
}: {
  clock: string;
  departure: number;
  onChange: (departure: number) => void;
}) {
  const { anchorEl, openAt, close } = useAnchorMenu();
  return (
    <>
      <ButtonBase
        aria-label={`Leaves ${clock}. Try another time`}
        onClick={openAt}
        sx={{ font: 'inherit', color: 'primary.light', borderRadius: 1 }}
      >
        Leaves {clock}
      </ButtonBase>
      <Popover
        anchorEl={anchorEl}
        open={!!anchorEl}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <Stack spacing={1} sx={{ p: 2, width: 230 }}>
          <TimeStringField
            label="Example departure"
            value={toTimeInput(departure)}
            onChange={(v) => onChange((v ? fromTimeInput(v) : null) ?? departure)}
          />
          <Typography variant="caption" color="text.secondary">
            Only an example. It is never saved.
          </Typography>
        </Stack>
      </Popover>
    </>
  );
}
