import Box from '@mui/material/Box';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { TimeField } from '@mui/x-date-pickers/TimeField';
import dayjs from 'dayjs';

// The date half of DateTimeFieldPair below, exported standalone for a
// caller that needs a bare date picker without an adjacent time field next
// to it — the wizard's own Activity "Start date" interleaves a Time-mode
// select and a conditional time field between the two instead of showing
// them side by side (see WizardStepContent.tsx's ActivityWhenFields).
// dayjs objects are constructed/read only at this component's own boundary —
// tripModel.ts does all date math on plain ISO strings, so nothing here ever
// hands a dayjs object back across that line.
// `error` shows under the field, marked as an error.
export function DateStringField({
  label,
  value,
  onChange,
  error,
}: {
  label: string;
  value: string | null; // 'YYYY-MM-DD'
  onChange: (value: string | null) => void;
  error?: string | null;
}) {
  return (
    <DatePicker
      label={label}
      value={value ? dayjs(value, 'YYYY-MM-DD') : null}
      onChange={(v) => onChange(v?.isValid() ? v.format('YYYY-MM-DD') : null)}
      slotProps={{ textField: { fullWidth: true, error: !!error, helperText: error } }}
    />
  );
}

// The time-string counterpart to DateStringField above ('HH:mm').
export function TimeStringField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null; // 'HH:MM'
  onChange: (value: string | null) => void;
}) {
  return (
    <TimeField
      label={label}
      value={value ? dayjs(value, 'HH:mm') : null}
      onChange={(v) => onChange(v?.isValid() ? v.format('HH:mm') : null)}
      fullWidth
    />
  );
}

// A date+time value (Activity's Starts/Ends, Stay's Check in/out, Transit's
// Departs/Arrives) as two independently-pickable real MUI inputs — a direct
// built-in replacement for the old app's hand-rolled pseudo-fields + picker
// dialogs.
export function DateTimeFieldPair({
  dateLabel,
  timeLabel,
  dateValue,
  timeValue,
  onDateChange,
  onTimeChange,
}: {
  dateLabel: string;
  timeLabel: string;
  dateValue: string | null; // 'YYYY-MM-DD'
  timeValue: string | null; // 'HH:MM'
  onDateChange: (value: string | null) => void;
  onTimeChange: (value: string | null) => void;
}) {
  return (
    // Side by side where both fit whole, else one above the other.
    <Box
      sx={{ display: 'grid', gap: 2, gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}
    >
      <DateStringField label={dateLabel} value={dateValue} onChange={onDateChange} />
      <TimeStringField label={timeLabel} value={timeValue} onChange={onTimeChange} />
    </Box>
  );
}
