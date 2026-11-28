import { createContext } from 'react';

// True inside a plan section that's selected by its drag handle, so each of its
// cards reads as selected, like a card selected on its own.
export const SelectedSectionContext = createContext(false);
