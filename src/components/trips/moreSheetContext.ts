import { createContext } from 'react';

// The phone's More sheet. A page puts its own rows in `slot`, which is on the page
// only while the sheet is open.
export const MoreSheetContext = createContext<{
  open: boolean;
  toggle: () => void;
  close: () => void;
  slot: HTMLElement | null;
  setSlot: (slot: HTMLElement | null) => void;
}>({ open: false, toggle: () => {}, close: () => {}, slot: null, setSlot: () => {} });
