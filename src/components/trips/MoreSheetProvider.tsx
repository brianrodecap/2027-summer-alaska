import { type ReactNode, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';

import { useOpenFor } from '../../state/useOpenFor';
import { usePhone } from '../../state/usePhone';
import { MoreSheetContext } from './moreSheetContext';

export function MoreSheetProvider({ children }: { children: ReactNode }) {
  const phone = usePhone();
  const { pathname } = useLocation();
  const { open, show, close } = useOpenFor(phone ? pathname : null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  const value = useMemo(
    () => ({ open, toggle: open ? close : show, close, slot, setSlot }),
    [open, show, close, slot],
  );
  return <MoreSheetContext.Provider value={value}>{children}</MoreSheetContext.Provider>;
}
