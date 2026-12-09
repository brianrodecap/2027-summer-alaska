import useMediaQuery from '@mui/material/useMediaQuery';

// A phone's width, where the bottom bar stands in for the header and toolbar.
export function usePhone(): boolean {
  return useMediaQuery((theme) => theme.breakpoints.down('sm'), { noSsr: true });
}
