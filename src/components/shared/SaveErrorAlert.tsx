import Alert from '@mui/material/Alert';
import type { SxProps, Theme } from '@mui/material/styles';

export function SaveErrorAlert({ error, sx }: { error: Error; sx?: SxProps<Theme> }) {
  return (
    <Alert severity="warning" sx={sx}>
      Your last change couldn't be saved in this browser, so it will be lost on reload. Export edits
      to keep it. ({error.message})
    </Alert>
  );
}
