import { createContext } from 'react';

import type { NowLine } from '../../model/nowLine';

// The day's now-line (null off today's date), shared by the day's list and the
// lists inside its plan tabs, so whichever one holds the row it sits above draws it.
export const NowLineContext = createContext<NowLine | null>(null);
