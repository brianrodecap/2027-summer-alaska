import Box from '@mui/material/Box';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useContext, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';

import { AssistantChatProvider } from '../components/assistant/AssistantChatProvider';
import { AssistantSheet } from '../components/assistant/AssistantSheet';
import { useAssistant } from '../components/assistant/useAssistant';
import { DAY_LIST_WIDTH } from '../components/day/dayLayout';
import { DayMapPanel } from '../components/day/DayMapPanel';
import { PickDayContext } from '../components/day/pickDayContext';
import { TripDayContext } from '../components/day/tripDayContext';
import { openDayOnScreen, useActiveDayDate } from '../components/day/useActiveDayDate';
import { AddToDayDialog } from '../components/daysview/AddToDayDialog';
import { DateStrip } from '../components/daysview/DateStrip';
import { DayList } from '../components/daysview/DayList';
import { DayNavigator } from '../components/daysview/DayNavigator';
import { DaysAppBar } from '../components/daysview/DaysAppBar';
import { DaysDialogs } from '../components/daysview/DaysDialogs';
import { selectedDayDate } from '../components/daysview/selectedDay';
import { SelectionBar } from '../components/daysview/SelectionBar';
import { SidebarSlot } from '../components/daysview/SidebarSlot';
import { useDateStrip } from '../components/daysview/useDateStrip';
import { useDayListNavigation } from '../components/daysview/useDayListNavigation';
import { useDayMapDialog } from '../components/daysview/useDayMapDialog';
import { useDaysDialogs } from '../components/daysview/useDaysDialogs';
import { useDaySwipe } from '../components/daysview/useDaySwipe';
import { Wordmark } from '../components/shared/Wordmark';
import { MoreSheetContext } from '../components/trips/moreSheetContext';
import { PlanMoreRows } from '../components/trips/PlanMoreRows';
import type { DayMode } from '../model/dayMode';
import { dayHasVisibleContent } from '../model/filters';
import { describeScenarioGroupProblems } from '../model/scenarioGroups';
import type { Day } from '../model/types';
import { createExpandedRows } from '../state/expandedRows';
import { MoveToDayProvider } from '../state/MoveToDayContext';
import { ExpandedRowsContext } from '../state/useExpandedRow';
import { useLiveDays } from '../state/useLiveDays';
import { usePhone } from '../state/usePhone';
import { useTripData } from '../state/useTripData';
import { useFilterSelection } from '../state/useTripSelections';
import { useTripSlug } from '../state/useTripSlug';
import { BRAND_NAVY } from '../theme';

// The trip's day list: an app bar (on a phone, just the wordmark over Plan), one block per day (with drag-and-drop
// reordering), and on wide screens a day navigator and a map-or-assistant pane
// beside it, plus the dialogs the rows open. Each of those lives in
// its own component or hook under components/daysview; this only wires them to
// the live days. Trip mode shows one day at a time at every width, with no
// navigator or map pane beside it.
export function DaysView({ mode = 'plan' }: { mode?: DayMode }) {
  const { view, data } = useTripData();
  const { activeFilterTokens } = useFilterSelection();
  const slug = useTripSlug();
  const { date } = useParams();
  const dialogs = useDaysDialogs();
  // Which cards are open, shared by the day list and the map's pins.
  const [expandedRows] = useState(createExpandedRows);
  // The days for what the reader has selected right now (scenario picks,
  // route tones, meal choices) — not the statically built view.days.
  const { days: liveDays, byDate: daysByDate } = useLiveDays();
  const mapDialog = useDayMapDialog();
  // The day the "Add to this day" wizard is open for.
  const [addWizardDay, setAddWizardDay] = useState<Day | null>(null);
  // Groups of alternatives without exactly one Ideal — surfaced on the
  // Manage-scenarios button and inside its dialog.
  const groupProblems = useMemo(() => (data ? describeScenarioGroupProblems(data) : []), [data]);

  const visibleDays = useMemo(
    () =>
      view
        ? liveDays.filter((day) =>
            // The view's own maps, not the live ones: a scenario tab the reader is not on
            // is judged by the verdict built against its own branch (see filters.ts).
            dayHasVisibleContent(day, activeFilterTokens, {
              activities: view.activitiesById,
              transits: view.transitsById,
            }),
          )
        : liveDays,
    [liveDays, activeFilterTokens, view],
  );
  // On wide screens, and always in Trip mode, the list shows one day: the URL's, or
  // the first the filters leave. Plan on narrower screens keeps the scrolling list.
  const wide = useMediaQuery((theme) => theme.breakpoints.up('lg'));
  const trip = mode === 'trip';
  const phone = usePhone();
  const single = wide || trip;
  const assistant = useAssistant(!trip);
  const [askedDate, setAskedDate] = useState<string | null>(null);
  const visibleDates = useMemo(() => visibleDays.map((day) => day.date), [visibleDays]);
  const selectedDate = selectedDayDate(visibleDates, date);
  const jumpToDay = useDayListNavigation(view, slug, date, mode, single ? selectedDate : null);
  const { ref: slideRef, ...swipe } = useDaySwipe(visibleDates, selectedDate, jumpToDay);
  const listedDays = useMemo(
    () => (single ? visibleDays.filter((day) => day.date === selectedDate) : visibleDays),
    [single, visibleDays, selectedDate],
  );
  // The single-day panel opens with the day's poster.
  const tripStart = view?.dateRange?.startDate ?? null;
  const { onPickDay, stripProps } = useDateStrip({
    dates: visibleDates,
    shownDate: selectedDate,
    clock: view?.clock,
    openDay: jumpToDay,
    covered: useContext(MoreSheetContext).open,
  });
  const poster = useMemo(() => (single ? { tripStart } : undefined), [single, tripStart]);
  // Drives DayMapSidebar — see that hook's own comment for why this is a
  // single scroll-tracked map rather than one per day. useActiveDayDate keys
  // its own effect on the joined date string, not array identity, so this
  // doesn't need its own memo.
  const scrolledDate = useActiveDayDate(listedDays.map((day) => day.date));
  const activeDate = single ? selectedDate : scrolledDate;
  const activeDay = activeDate ? (daysByDate.get(activeDate) ?? null) : null;

  // On a phone's Plan the assistant is asked about an open day, or about none.
  const askAI = () => {
    if (phone && !trip) setAskedDate(openDayOnScreen(visibleDates));
    assistant.open();
  };

  if (!view) return null;

  // The chat lives in a provider so a streaming reply re-renders only the assistant
  // panel, not this whole view.
  return (
    <AssistantChatProvider>
      <ExpandedRowsContext.Provider value={expandedRows}>
        <MoveToDayProvider>
          <Box>
            <Box sx={{ display: 'flex', justifyContent: trip ? 'center' : undefined }}>
              {!trip && (
                <>
                  <DayNavigator
                    days={visibleDays}
                    activeDate={activeDate}
                    bookings={data?.bookings ?? []}
                    tripStart={tripStart}
                    onSelectDay={jumpToDay}
                  />
                  <SidebarSlot
                    activeDay={activeDay}
                    view={assistant.sidebarView}
                    onViewChange={assistant.setSidebarView}
                  />
                </>
              )}
              {/* On wide screens the cards are compact, so the list keeps a set width
                and the map takes the rest. */}
              <Box
                sx={{
                  flex: {
                    xs: 1,
                    lg: `0 0 ${DAY_LIST_WIDTH.lg}px`,
                    xl: `0 0 ${DAY_LIST_WIDTH.xl}px`,
                  },
                  minWidth: 0,
                }}
              >
                {phone ? (
                  !trip && (
                    <Box
                      sx={{
                        display: 'flex',
                        justifyContent: 'flex-end',
                        bgcolor: BRAND_NAVY,
                        px: 1.5,
                        py: 1.25,
                      }}
                    >
                      <Wordmark />
                    </Box>
                  )
                ) : (
                  <DaysAppBar
                    mode={mode}
                    activeDate={activeDate}
                    legSummaries={view.legSummaries}
                    scenarioProblemCount={groupProblems.length}
                    onManageRoutes={() => dialogs.open('routes')}
                    onManageScenarios={() => dialogs.open('scenarios')}
                    onAskAI={assistant.open}
                  />
                )}
                <PickDayContext.Provider value={onPickDay}>
                  <TripDayContext.Provider value={trip}>
                    {/* Trip changes day on a sideways swipe anywhere here, below a short day
                    too. This box stays put, so a swipe during a slide still lands, and
                    keeps the sliding day from widening the page. */}
                    <Box
                      {...(trip ? swipe : undefined)}
                      sx={
                        trip
                          ? {
                              minHeight: '100dvh',
                              touchAction: 'pan-y pinch-zoom',
                              overflowX: 'clip',
                            }
                          : undefined
                      }
                    >
                      <Box ref={slideRef}>
                        <DayList
                          days={listedDays}
                          onOpenMap={mapDialog.openMap}
                          onAddEvent={setAddWizardDay}
                          poster={poster}
                          openDate={date}
                        />
                      </Box>
                    </Box>
                  </TripDayContext.Provider>
                </PickDayContext.Provider>
              </Box>
            </Box>
            {!trip && (
              <PlanMoreRows
                scenarioProblemCount={groupProblems.length}
                onManageRoutes={() => dialogs.open('routes')}
                onManageScenarios={() => dialogs.open('scenarios')}
                onAskAI={askAI}
              />
            )}
            {stripProps && <DateStrip {...stripProps} />}
            <DayMapPanel {...mapDialog.panelProps} />
            <DaysDialogs dialogs={dialogs} groupProblems={groupProblems} />
            <AddToDayDialog day={addWizardDay} onClose={() => setAddWizardDay(null)} />
            {/* Out of the strip's way while it's up. */}
            {!trip && !stripProps?.open && <SelectionBar />}
            <AssistantSheet
              open={assistant.sheetOpen}
              onClose={assistant.closeSheet}
              focusDay={phone && !trip ? (daysByDate.get(askedDate ?? '') ?? null) : activeDay}
            />
          </Box>
        </MoveToDayProvider>
      </ExpandedRowsContext.Provider>
    </AssistantChatProvider>
  );
}
