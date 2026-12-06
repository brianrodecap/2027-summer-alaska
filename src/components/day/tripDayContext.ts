import { createContext } from 'react';

// True inside Trip mode's day view, where a plan day's choices sit in a strip
// under the poster (PlanStrip) rather than at the fork.
export const TripDayContext = createContext(false);
