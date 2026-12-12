import Typography from '@mui/material/Typography';
import { APIProvider } from '@vis.gl/react-google-maps';
import type { ReactNode } from 'react';

import { getGoogleApiKey, hasGoogleApiKey } from '../../config/apiKeys';

// A map's children inside Google's provider when a key is saved, else where to add one.
export function GoogleMapProvider({ children }: { children: ReactNode }) {
  return hasGoogleApiKey() ? (
    <APIProvider apiKey={getGoogleApiKey()}>{children}</APIProvider>
  ) : (
    <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
      Add a Google API key in Settings to show the map.
    </Typography>
  );
}
