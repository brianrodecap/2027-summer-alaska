import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';

import { renderMaterialIcon } from './materialIcon';

const COPIED_MS = 2000;

// A booking's confirmation number, large enough to read out, with an icon-only
// copy button. A refused copy leaves the number on screen to select.
export function ConfirmationNumber({ number }: { number: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => {
    navigator.clipboard?.writeText(number).then(
      () => setCopied(true),
      () => undefined,
    );
  };
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1 }}>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: 'block', lineHeight: 1.2 }}
        >
          Confirmation
        </Typography>
        <Typography
          variant="h6"
          component="div"
          sx={{
            fontWeight: 700,
            letterSpacing: '0.06em',
            overflowWrap: 'anywhere',
            lineHeight: 1.3,
          }}
        >
          {number}
        </Typography>
      </Box>
      <IconButton
        size="small"
        onClick={copy}
        aria-label={copied ? 'Copied' : 'Copy confirmation number'}
      >
        {renderMaterialIcon(copied ? 'check' : 'content_copy', { fontSize: 'small' })}
      </IconButton>
    </Box>
  );
}
