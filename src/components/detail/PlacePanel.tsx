import EmailIcon from '@mui/icons-material/Email';
import LanguageIcon from '@mui/icons-material/Language';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PhoneIcon from '@mui/icons-material/Phone';
import PlaceIcon from '@mui/icons-material/Place';
import ScheduleIcon from '@mui/icons-material/Schedule';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import CircularProgress from '@mui/material/CircularProgress';
import Collapse from '@mui/material/Collapse';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { useNowOn } from '../../hooks/useNow';
import { hoursOn } from '../../model/placeHours';
import {
  autoPlaceImage,
  MAX_PHOTOS,
  photoMediaUrl,
  placePhotoImage,
} from '../../model/placePhotos';
import { type PlaceAuthorAttribution, placePhone, type PlacePhoto } from '../../model/places';
import type { Image, Place } from '../../model/types';
import { useTripData } from '../../state/useTripData';
import { TripDayContext } from '../day/tripDayContext';
import { materialIcon } from '../shared/materialIcon';
import { usePlaceDetails } from './usePlaceDetails';

const ExpandMoreIcon = materialIcon('expand_more');

// A section that starts folded behind a one-line header, one tap to open.
function Fold({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Box>
      <ButtonBase
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        sx={{ gap: 0.5, typography: 'caption', color: 'text.secondary' }}
      >
        {title}
        <ExpandMoreIcon fontSize="small" sx={{ transform: open ? 'rotate(180deg)' : 'none' }} />
      </ButtonBase>
      <Collapse in={open} unmountOnExit>
        {children}
      </Collapse>
    </Box>
  );
}

// Fallback shown when the API key isn't configured yet or a lookup fails —
// still gives a working outbound link so the feature degrades rather than
// dies. Uses query_place_id when we have the pinned id (an exact deep link
// to the right business), falling back to a plain text search otherwise.
function placeSearchUrl(place: Place): string {
  const query = encodeURIComponent(place.label);
  return place.id
    ? `https://www.google.com/maps/search/?api=1&query=${query}&query_place_id=${place.id}`
    : `https://www.google.com/maps/search/?api=1&query=${query}`;
}

// One attribution per distinct author (Google's own listing can repeat the
// same photographer across several photos) — the display name is always
// present, a profile link only sometimes.
function uniqueAttributions(photos: PlacePhoto[]): PlaceAuthorAttribution[] {
  const byName = new Map<string, PlaceAuthorAttribution>();
  for (const photo of photos) {
    const attribution = photo.authorAttributions?.[0];
    if (attribution && !byName.has(attribution.displayName)) {
      byName.set(attribution.displayName, attribution);
    }
  }
  return [...byName.values()];
}

// The phone/email rows are identical whether the number/address came from a
// live Places lookup or the document-import fallback — only the source
// differs, so both branches below share these instead of repeating the JSX.
function PhoneLine({ phone }: { phone: string }) {
  return (
    <Stack direction="row" spacing={1}>
      <PhoneIcon fontSize="small" color="action" />
      <Link href={`tel:${phone}`}>{phone}</Link>
    </Stack>
  );
}

function EmailLine({ email }: { email: string }) {
  return (
    <Stack direction="row" spacing={1}>
      <EmailIcon fontSize="small" color="action" />
      <Link href={`mailto:${email}`}>{email}</Link>
    </Stack>
  );
}

// A horizontal thumbnail strip of whatever photos Google currently lists for
// this place — live only: a click stores the picked photo as a PlacePhotoRef
// (see placePhotoImage), never the name these URLs are built from. Each <img> is
// fetched at a size matched to its own 120x90 display, not the larger size a
// chosen hero gets — requesting hero-sized media for every thumbnail here
// was pulling down several times the pixel data any of them needed, on every
// lookup. loading="lazy" also means a thumbnail scrolled out of the strip's
// own view is never fetched until a viewer actually scrolls to it. Google's
// terms require the author attribution shown alongside each photo, hence the
// caption line below the strip rather than dropping it. Clicking a thumbnail
// makes it the entity's hero image, the one its card shows.
function PlacePhotoStrip({
  photos,
  onSelect,
}: {
  photos: PlacePhoto[];
  onSelect?: (photo: PlacePhoto) => void;
}) {
  const attributions = useMemo(() => uniqueAttributions(photos), [photos]);
  if (!photos.length) return null;
  return (
    <Stack spacing={0.5}>
      <Stack direction="row" spacing={1} sx={{ overflowX: 'auto' }}>
        {photos.map((photo) => (
          <Box
            key={photo.name}
            component="img"
            src={photoMediaUrl(photo.name, 'thumbnail')}
            loading="lazy"
            alt=""
            title={photo.authorAttributions?.[0]?.displayName}
            onClick={onSelect && (() => onSelect(photo))}
            sx={{
              width: 120,
              height: 90,
              objectFit: 'cover',
              borderRadius: 1,
              flexShrink: 0,
              cursor: onSelect ? 'pointer' : 'default',
            }}
          />
        ))}
      </Stack>
      {attributions.length > 0 && (
        <Typography variant="caption" color="text.secondary">
          Photos:{' '}
          {attributions.map((a, i) => (
            <span key={a.displayName}>
              {i > 0 && ', '}
              {a.uri ? (
                <Link href={a.uri} target="_blank" rel="noopener">
                  {a.displayName}
                </Link>
              ) : (
                a.displayName
              )}
            </span>
          ))}
        </Typography>
      )}
    </Stack>
  );
}

// Only draws on fields the Places API (New) actually returns for this site's
// field mask — hours/website/maps link plus photos — still nothing from
// Enterprise+Atmosphere (no rating/reviews). Billing: see model/places.ts and
// model/placePhotos.ts.
export function PlacePanel({
  place,
  onSelectImage,
  onAutoImage,
  date,
}: {
  place: Place;
  // The day the card is on; hours and "Open now" are for that date. Omitted: the moment of viewing.
  date?: string;
  // Fires when a viewer clicks one thumbnail in the photo strip below,
  // naming it the entity's new hero image (see formatting.ts's
  // withHeroImage — every card writes this into its own top-level
  // `images`, not this place's, since that's the array firstImage always
  // checks first). An explicit click always overrides whatever onAutoImage
  // below has backfilled.
  onSelectImage: (image: Image) => void;
  // Fires at most once per place, automatically, the moment a live lookup
  // first returns a photo for a place that has no images of its own yet
  // (see the persisted ref below) — backfills Place.images (see
  // usePlaceImagePersist) so a browsed-but-never-edited activity/meal/stay/
  // transit still ends up with a photo without requiring a manual click.
  // Omitted where a caller has no Place-level images field to write back to.
  onAutoImage?: (image: Image) => void;
}) {
  const { details, loading, failed, configured } = usePlaceDetails(place.id);
  // Choosing a hero photo edits the card, so Trip mode only looks.
  const trip = useContext(TripDayContext);
  const { view } = useTripData();
  const now = useNowOn(date, view?.clock);
  const viewingOtherDay = date !== undefined && now === null;
  const photos = useMemo(() => (details?.photos ?? []).slice(0, MAX_PHOTOS), [details?.photos]);

  // Guards against persisting twice for the same place (React StrictMode's
  // double-invoke, or this effect re-running as `photos` gets a new array
  // identity on every fetch resolution) — reset whenever the place itself
  // changes, since a different place's lookup is a genuinely new backfill
  // opportunity, not a repeat of this one.
  const persistedPlaceId = useRef<string | null>(null);
  useEffect(() => {
    if (!onAutoImage || persistedPlaceId.current === place.id) return;
    const image = autoPlaceImage(place.id, place.images, photos.length);
    if (!image) return;
    persistedPlaceId.current = place.id;
    onAutoImage(image);
  }, [photos, place.id, place.images, onAutoImage]);

  // A named-but-unresolved place (place.id: null — a shipboard restaurant
  // with no static geolocation, or a lodging name a document import hasn't
  // had its real Place id picked for yet) has nothing to fetch at all — the
  // hooks above still get called every render (rules-of-hooks). Its own
  // fallback phone/website (if a document import captured them) are the
  // only things worth showing in that case; once a real id exists, the live
  // lookup below is the source of truth for both instead and these fallbacks
  // stop mattering. `email` has no live equivalent at all, so it's included
  // here too rather than only in this unresolved branch.
  if (!place.id) {
    if (!place.phone && !place.website && !place.email) return null;
    return (
      <Stack spacing={1} sx={{ mt: 1 }}>
        {place.phone && <PhoneLine phone={place.phone} />}
        {place.website && (
          <Stack direction="row" spacing={1}>
            <LanguageIcon fontSize="small" color="action" />
            <Link href={place.website} target="_blank" rel="noopener">
              {place.website}
            </Link>
          </Stack>
        )}
        {place.email && <EmailLine email={place.email} />}
      </Stack>
    );
  }

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
        <CircularProgress size={24} />
      </Box>
    );
  }

  if (!configured || failed || !details) {
    return (
      <Stack spacing={1} sx={{ mt: 1 }}>
        <Typography variant="body2" color="text.secondary">
          {configured
            ? 'Live details unavailable right now.'
            : 'Add your Google API key in Settings.'}
        </Typography>
        {place.phone && <PhoneLine phone={place.phone} />}
        <Link href={placeSearchUrl(place)} target="_blank" rel="noopener">
          Search Google Maps
        </Link>
      </Stack>
    );
  }

  const phone = placePhone(details, place);
  // The day's own hours, with "Open now" only on today's date; the week folds below.
  const hours = details.regularOpeningHours;
  const weekLines = hours?.weekdayDescriptions;
  const dayHours = date ? hoursOn(weekLines, date) : null;
  const verdict = hours?.openNow ? 'Open now' : 'Closed now';
  const hoursSummary = viewingOtherDay
    ? (dayHours ?? 'Hours not listed')
    : [verdict, dayHours].filter(Boolean).join(' · ');

  return (
    <Stack spacing={1.5} sx={{ mt: 1 }}>
      {details.formattedAddress && (
        <Stack direction="row" spacing={1}>
          <PlaceIcon fontSize="small" color="action" />
          <Typography variant="body2">{details.formattedAddress}</Typography>
        </Stack>
      )}
      {phone && <PhoneLine phone={phone} />}
      {/* No Places API field for email, live or otherwise — shown from the
          fallback captured at document-import time regardless of whether
          this place has since been resolved to a real id. */}
      {place.email && <EmailLine email={place.email} />}
      {details.regularOpeningHours && (
        <Stack direction="row" spacing={1}>
          <ScheduleIcon fontSize="small" color="action" />
          <Box>
            <Typography variant="body2">{hoursSummary}</Typography>
            {weekLines && weekLines.length > 0 && (
              <Fold title="Hours for the week">
                {weekLines.map((line) => (
                  <Typography key={line} variant="caption" color="text.secondary" component="div">
                    {line}
                  </Typography>
                ))}
              </Fold>
            )}
          </Box>
        </Stack>
      )}
      <Stack direction="row" spacing={2}>
        {details.websiteUri && (
          <Link
            href={details.websiteUri}
            target="_blank"
            rel="noopener"
            sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}
          >
            <LanguageIcon fontSize="small" /> Website
          </Link>
        )}
        {details.googleMapsUri && (
          <Link
            href={details.googleMapsUri}
            target="_blank"
            rel="noopener"
            sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}
          >
            <OpenInNewIcon fontSize="small" /> View on Google Maps
          </Link>
        )}
      </Stack>
      {photos.length > 0 && (
        <Fold title={`Photos (${photos.length})`}>
          <PlacePhotoStrip
            photos={photos}
            onSelect={
              trip
                ? undefined
                : (photo) => place.id && onSelectImage(placePhotoImage(place.id, photo, photos))
            }
          />
        </Fold>
      )}
    </Stack>
  );
}
