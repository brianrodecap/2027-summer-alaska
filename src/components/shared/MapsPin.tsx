import Box from '@mui/material/Box';
import { useId } from 'react';

// A map pin in Google Maps' colors, marking what opens there. The colors are that
// brand's, not theme tokens, so it is drawn here and not taken from materialIcon.
export function MapsPin({ size = 20 }: { size?: number }) {
  const clip = useId();
  return (
    <Box
      component="svg"
      aria-hidden
      viewBox="0 0 24 32"
      sx={{ width: size * 0.75, height: size, flexShrink: 0 }}
    >
      <clipPath id={clip}>
        <path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 20 12 20s12-11 12-20C24 5.4 18.6 0 12 0z" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect width="24" height="32" fill="#34a853" />
        <path d="M0 0h12v12L0 24z" fill="#fbbc04" />
        <path d="M0 0h12L4 4 0 14z" fill="#ea4335" />
        <path d="M12 0h12v6L12 12z" fill="#4285f4" />
        <path d="M24 4v8L8 28 4 22z" fill="#4285f4" />
      </g>
      <circle cx="12" cy="11.5" r="4.5" fill="#fff" />
    </Box>
  );
}
