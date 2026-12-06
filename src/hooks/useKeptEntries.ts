import { useState } from 'react';

// Every entry a keyed lookup has resolved so far, kept while a new batch loads.
// usePlaceCoordinates and useSegmentLookup hand back an empty map until a changed
// batch has resolved in full; for lookups whose answer for a key never changes
// (a place's coordinates, the road between two places) the old answers still hold,
// so a map keeps drawing them instead of blinking out.
export function useKeptEntries<K, V>(latest: Map<K, V>): Map<K, V> {
  const [seen, setSeen] = useState(latest);
  const [kept, setKept] = useState(latest);
  if (latest !== seen) {
    setSeen(latest);
    if (latest.size > 0) setKept((prev) => new Map([...prev, ...latest]));
  }
  return kept;
}
