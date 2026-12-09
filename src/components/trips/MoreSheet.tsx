import Divider from '@mui/material/Divider';
import List from '@mui/material/List';
import { useContext, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { exportEdits } from '../../model/exportEdits';
import { useTripData } from '../../state/useTripData';
import { useTripSlug } from '../../state/useTripSlug';
import { BottomSheet } from '../shared/BottomSheet';
import { SaveErrorAlert } from '../shared/SaveErrorAlert';
import { SettingsDialog } from '../shared/SettingsDialog';
import { MoreRow } from './MoreRow';
import { MoreSheetContext } from './moreSheetContext';
import { TravelersDialog } from './TravelersDialog';

// Everything a phone reaches from the bottom bar's More tab: unsaved edits, the
// page's own rows (see MoreSheetContext), then the trip and site sections.
export function MoreSheet() {
  const { open, close, setSlot } = useContext(MoreSheetContext);
  const { view, data, dirtyCollections, canUndo, undoLast, saveError } = useTripData();
  const slug = useTripSlug();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'travelers' | 'settings' | null>(null);
  const unsaved = canUndo || dirtyCollections.size > 0;

  return (
    <>
      <BottomSheet open={open} label="More" onClose={close}>
        {saveError && <SaveErrorAlert error={saveError} sx={{ mx: 1.5, mb: 1, flexShrink: 0 }} />}
        <List disablePadding sx={{ overflowY: 'auto' }}>
          {canUndo && <MoreRow icon="undo" label="Undo last change" onClick={undoLast} />}
          {data && dirtyCollections.size > 0 && (
            <MoreRow
              icon="download"
              label="Export edits"
              onClick={() => exportEdits(data, dirtyCollections)}
            />
          )}
          {unsaved && <Divider />}
          <div ref={setSlot} />
          <MoreRow icon="luggage" label="All trips" onClick={() => navigate('/')} />
          {/* A one-leg trip's overview is its days. */}
          {view && view.legSummaries.length !== 1 && (
            <MoreRow icon="map" label="Trip overview" onClick={() => navigate(`/${slug}`)} />
          )}
          <MoreRow icon="paid" label="Budget" onClick={() => navigate(`/${slug}/budget`)} />
          {view && (
            <MoreRow icon="group" label="Travelers" onClick={() => setDialog('travelers')} />
          )}
          <MoreRow
            icon="settings"
            label="Settings"
            note="color, API keys"
            onClick={() => setDialog('settings')}
          />
        </List>
      </BottomSheet>
      {dialog === 'travelers' && <TravelersDialog onClose={() => setDialog(null)} />}
      <SettingsDialog open={dialog === 'settings'} onClose={() => setDialog(null)} />
    </>
  );
}
