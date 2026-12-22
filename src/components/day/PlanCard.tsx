import ButtonBase from '@mui/material/ButtonBase';
import { alpha } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

import type { ScenarioTrack } from '../../model/types';
import { useScenarioSelection } from '../../state/useTripSelections';
import { renderMaterialIcon } from '../shared/materialIcon';

// One plan of a choice: its icon and name in its tone, outlined while picked.
// Tapping it picks the plan.
export function PlanCard({
  track,
  summary,
}: {
  track: ScenarioTrack;
  // A line under the name, such as what the plan holds.
  summary?: ReactNode;
}) {
  const { selectScenario } = useScenarioSelection();
  const { active } = track;
  const color = track.scenario.tone === 'ideal' ? 'primary' : 'error';
  return (
    <ButtonBase
      data-testid={`scenario-chip-${track.scenario._id}`}
      aria-pressed={active}
      onClick={() => selectScenario(track.groupKey, track.scenario._id)}
      sx={(theme) => ({
        flex: '1 1 9rem',
        minWidth: 0,
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: 0.25,
        p: 1.25,
        borderRadius: 2,
        textAlign: 'left',
        bgcolor: alpha(theme.palette[color].main, active ? 0.2 : 0.08),
        outline: active ? `2px solid ${theme.palette[color].main}` : 'none',
      })}
    >
      <Typography
        variant="caption"
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.5,
          color: color === 'primary' ? 'primary.light' : 'error.main',
          fontWeight: 700,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
        }}
      >
        {renderMaterialIcon(track.scenario.icon, { fontSize: 'small' })}
        {track.scenario.label}
      </Typography>
      {summary && (
        <Typography variant="caption" color="text.secondary">
          {summary}
        </Typography>
      )}
    </ButtonBase>
  );
}
