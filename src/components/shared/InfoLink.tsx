import Link from '@mui/material/Link';
import type { ReactNode } from 'react';

import { OUTSIDE_LINK_PROPS } from './outsideLink';

// A tappable deep link (a Weather-app link today, but any URL works)
// wrapping content when one resolved, rendered plain otherwise — the same
// optional-link shape every weather, elevation and travel reading on the site
// can have.
export function InfoLink({
  href,
  label,
  children,
}: {
  href?: string | null;
  // An accessible name, when the visible text doesn't say where the link goes.
  label?: string;
  children: ReactNode;
}) {
  if (!href) return <>{children}</>;
  return (
    <Link
      href={href}
      aria-label={label}
      // Stops the click from bubbling up to a clickable ancestor, such as a
      // timeline card, which would otherwise open in the same tap.
      onClick={(event) => event.stopPropagation()}
      {...OUTSIDE_LINK_PROPS}
    >
      {children}
    </Link>
  );
}
