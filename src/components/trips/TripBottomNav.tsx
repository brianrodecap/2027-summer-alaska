import BottomNavigation from '@mui/material/BottomNavigation';
import BottomNavigationAction from '@mui/material/BottomNavigationAction';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import { useMatch, useNavigate } from 'react-router-dom';

import { useOpenDayMode } from '../../state/useDayMode';
import { useTripSection, useTripSlug } from '../../state/useTripSlug';
import { BOTTOM_NAV_HEIGHT } from '../day/dayLayout';
import { renderMaterialIcon } from '../shared/materialIcon';

const TABS = [
  { value: 'trip', label: 'Today', icon: 'today' },
  { value: 'days', label: 'Days', icon: 'calendar_month' },
  { value: 'budget', label: 'Budget', icon: 'paid' },
] as const;
type Tab = (typeof TABS)[number]['value'];

// A phone's trip sections. Today opens Trip on its own day; Days opens Plan on the
// day on screen. Either one is remembered as the reader's pick. Hidden from `sm` up,
// where the day toolbar's Plan | Trip switch does the job.
export function TripBottomNav() {
  const slug = useTripSlug();
  const navigate = useNavigate();
  const openDayMode = useOpenDayMode();
  const section = useTripSection();
  // Trip's URL day is the day on screen: it shows one day at a time.
  const tripDay = useMatch('/:slug/trip/:date')?.params.date;
  const value = TABS.some((tab) => tab.value === section) ? section : null;

  const select = (tab: Tab) => {
    if (tab === 'trip') openDayMode('trip');
    else if (tab === 'days') openDayMode('plan', tripDay);
    else navigate(`/${slug}/budget`);
  };

  // The spacer keeps the page's end clear of the bar.
  return (
    <>
      <Box
        aria-hidden
        sx={{
          display: { xs: 'block', sm: 'none' },
          height: `calc(${BOTTOM_NAV_HEIGHT}px + env(safe-area-inset-bottom))`,
        }}
      />
      <Paper
        component="nav"
        aria-label="Trip sections"
        elevation={3}
        sx={{
          display: { xs: 'block', sm: 'none' },
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 'appBar',
          pb: 'env(safe-area-inset-bottom)',
        }}
      >
        <BottomNavigation
          showLabels
          value={value}
          onChange={(_, next: Tab) => select(next)}
          sx={{ height: BOTTOM_NAV_HEIGHT }}
        >
          {TABS.map((tab) => (
            <BottomNavigationAction
              key={tab.value}
              value={tab.value}
              label={tab.label}
              icon={renderMaterialIcon(tab.icon)}
            />
          ))}
        </BottomNavigation>
      </Paper>
    </>
  );
}
