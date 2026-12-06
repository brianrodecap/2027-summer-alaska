import { useState } from 'react';

// The pointsKey FitBoundsToPoints refits on, for a map that frames what it shows once
// and then leaves the camera to the reader. `subject` is what the map shows (a route,
// a day's plan): a new subject is framed afresh. While its roads load (`settled`
// false) it refits as each one arrives; once they all have, edits that add or move
// points keep the reader's zoom and pan.
export function useFrameKey(subject: string, settled: boolean, pointCount: number): string {
  const [framed, setFramed] = useState<string | null>(null);
  if (settled && pointCount > 0 && framed !== subject) setFramed(subject);
  return framed === subject ? `${subject}:framed` : `${subject}:${pointCount}`;
}
