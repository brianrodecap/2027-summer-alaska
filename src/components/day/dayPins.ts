import { createContext, useContext } from 'react';

export interface DayPins {
  numbers: ReadonlyMap<string, number>; // mapPinNumbers, by pinIds
  color: string;
}

export const DayPinsContext = createContext<DayPins>({ numbers: new Map(), color: '' });

// Whether the row being drawn has no map number: it shows as a flat line, with
// no card and no photo. The map decides, so the two can't disagree.
export const RowFlatContext = createContext(false);

export function useDayPin(pinId: string): { number: number | undefined; color: string } {
  const { numbers, color } = useContext(DayPinsContext);
  return { number: numbers.get(pinId), color };
}

// Where a row's alerts go: an item of their own above the row's dot, so the dot stays
// level with the row's name. A card drawn outside a timeline row has no slot and
// keeps its alerts inside itself.
export const RowAlertsSlotContext = createContext<HTMLElement | null>(null);

// Whether the row being drawn is above the now-line: it steps back.
export const RowFinishedContext = createContext(false);
