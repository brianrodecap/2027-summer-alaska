import { DAY_MODES, type DayMode } from '../model/dayMode';
import { safeGetItem, safeSetItem } from './safeStorage';

// The reader's last Plan/Trip pick, kept per device. Null until they pick, so the
// default can follow the screen size.
const STORAGE_KEY = 'dayMode';

export function getStoredDayMode(storage?: Storage): DayMode | null {
  const stored = safeGetItem(STORAGE_KEY, storage);
  return DAY_MODES.find((mode) => mode === stored) ?? null;
}

export function setStoredDayMode(mode: DayMode, storage?: Storage): void {
  safeSetItem(STORAGE_KEY, mode, storage);
}
