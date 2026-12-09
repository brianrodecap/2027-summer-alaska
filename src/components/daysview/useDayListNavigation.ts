import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';

import { type DayMode, dayModePath, tripOpeningDate } from '../../model/dayMode';
import { tripDateAt } from '../../model/nowLine';
import type { TripView } from '../../model/types';
import { dayElementId } from '../day/dayLayout';

// How the URL's date and the day list stay in step: scrolling to it, picking a day
// to open on the bare route, and naming the day the single-day panel shows. Returns a function that scrolls to
// a day and puts it in the URL, for pickers beside the list.
export function useDayListNavigation(
  view: TripView | null,
  slug: string,
  date: string | undefined,
  mode: DayMode,
  // The day the single-day panel shows; null in the scrolling list.
  shownDate: string | null,
) {
  const navigate = useNavigate();

  // `view` is a fresh object every time data is edited (setData ->
  // buildTripView recompute), so it can't be trusted as a "did the URL's
  // date actually change" signal on its own — that would re-scroll to
  // `date` on every edit, fighting any scrolling the user had done since.
  // This only auto-scrolls once per distinct `date`, retrying only until
  // `view` first becomes available, to cover the case where the day's
  // element doesn't exist in the DOM yet (data still loading on first
  // mount) — depending on `viewLoaded` rather than `view` itself keeps the
  // effect from re-firing on every later edit once that first load has
  // happened.
  const scrolledDateRef = useRef<string | undefined>(undefined);
  const viewLoaded = Boolean(view);
  useEffect(() => {
    if (!date || scrolledDateRef.current === date) return;
    const el = document.getElementById(dayElementId(date));
    if (!el) return;
    el.scrollIntoView({ block: 'start' });
    scrolledDateRef.current = date;
  }, [date, viewLoaded]);

  // Landing on the bare /days route (no date in the URL) — as opposed to a
  // direct link to a specific day — defaults to today's date when today
  // falls within the trip, so opening the day list mid-trip doesn't strand
  // the traveler back at day one. Redirecting (rather than just scrolling)
  // reuses the scroll effect above and leaves the URL correctly reflecting
  // what's on screen, same as picking today from "Jump to a day" would.
  // Trip always opens on a day: see tripOpeningDate.
  useEffect(() => {
    if (date || !view?.dateRange) return;
    const today = tripDateAt(Date.now(), view.clock);
    let opening: string | null = null;
    if (mode === 'trip') {
      opening = tripOpeningDate(
        view.days.map((day) => day.date),
        today,
      );
    } else if (today >= view.dateRange.startDate && today <= view.dateRange.endDate) {
      opening = today;
    }
    if (opening) navigate(dayModePath(slug, mode, opening), { replace: true });
  }, [date, view, slug, mode, navigate]);

  // The URL names the day on screen, even when the filters hide the one it asked for.
  useEffect(() => {
    if (date && shownDate && date !== shownDate) {
      navigate(dayModePath(slug, mode, shownDate), { replace: true });
    }
  }, [date, shownDate, slug, mode, navigate]);

  return (selected: string) => {
    // A day the list does not show yet (the single-day panel shows one) is scrolled to
    // by the effect above once it is on screen.
    const el = document.getElementById(dayElementId(selected));
    if (el) {
      el.scrollIntoView({ block: 'start' });
      scrolledDateRef.current = selected;
    }
    navigate(dayModePath(slug, mode, selected), { replace: true });
  };
}
