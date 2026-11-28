import ButtonBase from '@mui/material/ButtonBase';
import ClickAwayListener from '@mui/material/ClickAwayListener';
import Link from '@mui/material/Link';
import Tooltip from '@mui/material/Tooltip';
import useMediaQuery from '@mui/material/useMediaQuery';
import { type ReactNode, useState } from 'react';

import { OUTSIDE_LINK_PROPS } from '../shared/outsideLink';

interface ReadingTipProps {
  tip: string;
  // Null where there's no Weather link.
  href: string | null;
  children: ReactNode;
}

// A touch screen has only the tap: it opens the tooltip, with the Weather link
// inside, until the next tap anywhere else, so only one is ever open. Starting a
// scroll on a reading opens nothing.
function TapTip({ tip, href, children }: ReadingTipProps) {
  const [open, setOpen] = useState(false);
  return (
    // Listens only while open: every day's readings would otherwise answer every tap.
    <ClickAwayListener
      onClickAway={() => setOpen(false)}
      mouseEvent={open ? 'onClick' : false}
      touchEvent={open ? 'onTouchEnd' : false}
    >
      <Tooltip
        describeChild
        open={open}
        disableHoverListener
        disableFocusListener
        disableTouchListener
        title={
          href ? (
            <>
              {tip}
              <br />
              <Link href={href} target="_blank" rel="noopener" color="inherit">
                Open in Weather
              </Link>
            </>
          ) : (
            tip
          )
        }
      >
        <ButtonBase
          onClick={() => setOpen((was) => !was)}
          // set in its line of text, on the same baseline
          sx={{ font: 'inherit', display: 'inline', verticalAlign: 'baseline' }}
        >
          {children}
        </ButtonBase>
      </Tooltip>
    </ClickAwayListener>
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
