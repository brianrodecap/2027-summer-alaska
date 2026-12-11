import { createContext } from 'react';

// Offers the trip's other days, from the day whose date was tapped. Undefined where
// there is nowhere to jump to.
export const PickDayContext = createContext<((date: string) => void) | undefined>(undefined);
