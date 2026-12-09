import { useCallback, useState } from 'react';

// Something that is open over one `key` (a page, a day): moving to another by any
// route closes it, and so does `key` going null, where it has no place.
export function useOpenFor(key: string | null) {
  const [openFor, setOpenFor] = useState<string | null>(null);
  if (openFor !== null && openFor !== key) setOpenFor(null);
  const show = useCallback(() => setOpenFor(key), [key]);
  const close = useCallback(() => setOpenFor(null), []);
  return { open: openFor !== null, show, close };
}
