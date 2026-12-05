import { useMatch, useParams } from 'react-router-dom';

// The trip's slug, for components under TripLayout (which renders nothing without one).
export function useTripSlug(): string {
  const { slug } = useParams();
  if (!slug) throw new Error('useTripSlug used outside a trip route');
  return slug;
}

// The trip section on screen ('days', 'trip', 'budget'), or undefined on the overview.
export function useTripSection(): string | undefined {
  return useMatch('/:slug/:section/*')?.params.section;
}
