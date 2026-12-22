import { useState } from 'react';

import { usePlayback } from '../../hooks/usePlayback';
import { previewCaption, previewState, previewSteps, previewTotal } from '../../model/routePlanner';
import { reverseVariant } from '../../model/routeReverse';
import type { RouteSelection } from './useRouteSelection';

// A preview drives the variant it was started on over ten seconds, timed from its
// stored drive times and stops, until it is closed.
// `resolved` is whether every place on it has coordinates to drive between.
export function useRoutePreview({ view, current }: RouteSelection, resolved: boolean) {
  const playback = usePlayback(10_000);
  const [preview, setPreview] = useState<{ reversed: boolean } | null>(null);
  const reversed = preview?.reversed ?? false;
  const variant =
    preview && current && resolved ? (reversed ? reverseVariant(current) : current) : null;
  const schedule = variant ? previewSteps(variant) : [];
  const minute = playback.progress * previewTotal(schedule);
  const at = variant ? previewState(schedule, minute) : null;
  const stop =
    at?.stop != null && current ? (reversed ? current.places.length - 1 - at.stop : at.stop) : null;
  const caption =
    variant && at && view
      ? previewCaption(variant, at, reversed ? view.from.label : view.to.label)
      : null;
  return {
    playback,
    reversed,
    running: variant !== null,
    minute,
    at,
    // The place it is stopped at, as an index into the variant's own places.
    stop,
    caption,
    start: (backwards: boolean) => {
      setPreview({ reversed: backwards });
      playback.seek(0);
      playback.play();
    },
    close: () => {
      playback.pause();
      setPreview(null);
    },
  };
}
