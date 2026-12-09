import Divider from '@mui/material/Divider';
import { useContext } from 'react';
import { createPortal } from 'react-dom';

import { MoreRow } from './MoreRow';
import { MoreSheetContext } from './moreSheetContext';

// Plan mode's own tools, as rows of the phone's More sheet.
export function PlanMoreRows({
  scenarioProblemCount,
  onManageRoutes,
  onManageScenarios,
  onAskAI,
}: {
  scenarioProblemCount: number;
  onManageRoutes: () => void;
  onManageScenarios: () => void;
  onAskAI: () => void;
}) {
  const { slot } = useContext(MoreSheetContext);
  if (!slot) return null;
  return createPortal(
    <>
      <MoreRow icon="route" label="Routes" onClick={onManageRoutes} />
      <MoreRow
        icon="alt_route"
        label="Scenarios"
        note={scenarioProblemCount ? `${scenarioProblemCount} need attention` : undefined}
        onClick={onManageScenarios}
      />
      <MoreRow icon="auto_awesome" label="Ask AI" onClick={onAskAI} />
      <Divider />
    </>,
    slot,
  );
}
