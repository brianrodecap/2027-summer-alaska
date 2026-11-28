import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Link from '@mui/material/Link';
import Popover from '@mui/material/Popover';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { type ReactNode, useState } from 'react';

import { OUTSIDE_LINK_PROPS } from '../shared/outsideLink';

interface ReadingTipProps {
  tip: string;
  // Null where there's no Weather link.
  href: string | null;
  children: ReactNode;
}

// A touch screen has only the tap: it opens a small popup saying what the reading
// is, with the Weather link as a button. A tap anywhere else closes it. A popover
// rather than a tooltip: the link is part of it, so tapping it can't close it
// first.
function TapTip({ tip, href, children }: ReadingTipProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <ButtonBase
        aria-haspopup="dialog"
        onClick={(e) => setAnchor(e.currentTarget)}
        // set in its line of text, on the same baseline
        sx={{ font: 'inherit', display: 'inline', verticalAlign: 'baseline' }}
      >
        {children}
      </ButtonBase>
      <Popover
        open={anchor !== null}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        transformOrigin={{ vertical: 'top', horizontal: 'center' }}
      >
        <Stack sx={{ px: 2, py: 1, gap: 0.5, alignItems: 'flex-start' }}>
          <Typography variant="body2">{tip}</Typography>
          {href && (
            <Button
              href={href}
              target="_blank"
              rel="noopener"
              variant="outlined"
              sx={{ minHeight: 44 }}
            >
              Open in Weather
            </Button>
          )}
        </Stack>
      </Popover>
    </>
  );
}

// One of the header's live readings, with a tooltip saying what it is and where.
// With a mouse or keyboard, hovering or focusing shows the tooltip, and following
// the reading opens the Weather app.
export function ReadingTip(props: ReadingTipProps) {
  // noSsr: right on the first draw, with no second one on a touch screen.
  const touch = useMediaQuery('(hover: none)', { noSsr: true });
  if (touch) return <TapTip {...props} />;
  const { tip, href, children } = props;
  return (
    // The tooltip describes the reading; it must not replace its name.
    <Tooltip describeChild title={tip}>
      {href ? (
        <Link href={href} {...OUTSIDE_LINK_PROPS}>
          {children}
        </Link>
      ) : (
        <span tabIndex={0}>{children}</span>
      )}
    </Tooltip>
  );
}
