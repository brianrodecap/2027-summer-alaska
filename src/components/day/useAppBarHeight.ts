import { usePhone } from '../../state/usePhone';
import { DAYS_APP_BAR_HEIGHT } from './dayLayout';

// How much of the top of the screen the day list's bar covers. A phone has none.
export function useAppBarHeight(): string {
  return usePhone() ? '0rem' : DAYS_APP_BAR_HEIGHT;
}
