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
