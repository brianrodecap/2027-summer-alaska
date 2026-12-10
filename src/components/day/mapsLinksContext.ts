import { createContext } from 'react';

// Each travel line's Google Maps link (see model/mapsChain), by its segment key,
// worked out over the whole day so a plan's own list runs on past its end.
export const MapsLinksContext = createContext<ReadonlyMap<string, string>>(new Map());
