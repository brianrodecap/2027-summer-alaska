import Link from '@mui/material/Link';
import type { ReactNode } from 'react';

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
      target="_blank"
      rel="noopener"
      aria-label={label}
      // Stops the click from bubbling up to a clickable ancestor — the
      // day header's AccordionSummary would otherwise toggle expand/collapse
      // in the same tap that opens the external link.
      onClick={(event) => event.stopPropagation()}
      sx={{ color: 'inherit', textDecoration: 'none' }}
    >
      {children}
    </Link>
  );
}
