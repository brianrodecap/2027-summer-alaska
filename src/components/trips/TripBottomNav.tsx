import Badge from '@mui/material/Badge';
import BottomNavigation from '@mui/material/BottomNavigation';
import BottomNavigationAction from '@mui/material/BottomNavigationAction';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import { alpha } from '@mui/material/styles';
import { useContext, useMemo } from 'react';
import { useMatch } from 'react-router-dom';

import { describeScenarioGroupProblems } from '../../model/scenarioGroups';
import { useOpenDayMode } from '../../state/useDayMode';
import { useTripData } from '../../state/useTripData';
import { useTripSection } from '../../state/useTripSlug';
import { BOTTOM_NAV_CLEARANCE, BOTTOM_NAV_HEIGHT, BOTTOM_NAV_OFFSET } from '../day/dayLayout';
import { renderMaterialIcon } from '../shared/materialIcon';
import { MoreSheet } from './MoreSheet';
import { MoreSheetContext } from './moreSheetContext';

const TABS = [
  { value: 'days', label: 'Plan', icon: 'calendar_month' },
  { value: 'trip', label: 'Trip', icon: 'today' },
  { value: 'more', label: 'More', icon: 'menu' },
] as const;
type Tab = (typeof TABS)[number]['value'];

// A phone's trip sections. Trip opens on its own day; Plan opens on the day on
// screen. Either one is remembered as the reader's pick. More raises the sheet that
// reaches everything else, marked while edits wait to be exported or, in Plan, a
// scenario group needs attention. Hidden from `sm`
// up, where the header and the day toolbar do these jobs.
export function TripBottomNav() {
  const { open, toggle, close } = useContext(MoreSheetContext);
  const { data, dirtyCollections, saveError } = useTripData();
  const unsaved = dirtyCollections.size > 0 || saveError !== null;
  const openDayMode = useOpenDayMode();
  const section = useTripSection();
  // Scenario groups are Plan's to fix, so only Plan marks them.
  const groupProblem = useMemo(
    () => section === 'days' && !!data && describeScenarioGroupProblems(data).length > 0,
    [section, data],
  );
  // Trip's URL day is the day on screen: it shows one day at a time.
  const tripDay = useMatch('/:slug/trip/:date')?.params.date;
  // Every section but the days is reached through More.
  const value = open || (section !== 'days' && section !== 'trip') ? 'more' : section;

  const select = (tab: Tab) => {
    if (tab === 'more') return toggle();
    close();
    if (tab === 'trip') openDayMode('trip');
    else openDayMode('plan', tripDay);
  };

  // The spacer keeps the page's end clear of the bar.
  return (
    <>
      <Box
        aria-hidden
        sx={{
          display: { xs: 'block', sm: 'none' },
          height: BOTTOM_NAV_CLEARANCE,
        }}
      />
      <Paper
        component="nav"
        aria-label="Trip sections"
        elevation={8}
        sx={{
          display: { xs: 'block', sm: 'none' },
          position: 'fixed',
          left: 20,
          right: 20,
          bottom: BOTTOM_NAV_OFFSET,
          zIndex: 'appBar',
          p: 0.5,
          border: 1,
          borderColor: 'divider',
          borderRadius: '36px',
          backgroundImage: 'none',
          bgcolor: (theme) => alpha(theme.palette.background.paper, 0.85),
          backdropFilter: 'blur(18px) saturate(1.6)',
        }}
      >
        <BottomNavigation
          showLabels
          value={value}
          onChange={(_, next: Tab) => select(next)}
          sx={{
            height: BOTTOM_NAV_HEIGHT,
            bgcolor: 'transparent',
            '& .MuiBottomNavigationAction-root': {
              minWidth: 0,
              maxWidth: 'none',
              p: 0,
              borderRadius: '30px',
            },
            '& .MuiBottomNavigationAction-root.Mui-selected': { bgcolor: 'action.selected' },
            '& .MuiBottomNavigationAction-label, & .MuiBottomNavigationAction-label.Mui-selected': {
              fontSize: '0.6875rem',
              fontWeight: 700,
              mt: 0.25,
            },
          }}
        >
          {TABS.map((tab) => (
            <BottomNavigationAction
              key={tab.value}
              value={tab.value}
              label={tab.label}
              icon={
                <Badge
                  variant="dot"
                  color="warning"
                  invisible={tab.value !== 'more' || !(unsaved || groupProblem)}
                >
                  {renderMaterialIcon(tab.icon)}
                </Badge>
              }
            />
          ))}
        </BottomNavigation>
      </Paper>
      <MoreSheet />
    </>
  );
}
