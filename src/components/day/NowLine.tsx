import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
// A full-width line across the day, labelled at its right end.
export function NowLineMarker({ label }: { label: string }) {
  return (
    <Box
      component="li"
      role="separator"
      aria-label={label}
      sx={{ display: 'flex', alignItems: 'center', gap: 1, listStyle: 'none', py: 0.5 }}
    >
      <Box sx={{ flex: 1, height: 2, bgcolor: 'secondary.main', borderRadius: 1 }} />
      <Typography
        variant="caption"
        sx={{ color: 'secondary.main', fontWeight: 700, whiteSpace: 'nowrap' }}
      >
        {label}
      </Typography>
    </Box>
  );
}
