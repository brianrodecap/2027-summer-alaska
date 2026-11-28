// One IntersectionObserver per distinct rootMargin, shared by every caller:
// DayTimeline's ActivityNode/AvatarOrDot watch one element per row (100+ rows
// for a trip this size), and standing up that many separate observers on mount
// is wasted work an observer's own multi-target .observe() API already exists
// to avoid.
const sharedObservers = new Map<
  string,
  { observer: IntersectionObserver; callbacks: Map<Element, (isIntersecting: boolean) => void> }
>();

function getSharedObserver(rootMargin: string) {
  let entry = sharedObservers.get(rootMargin);
  if (!entry) {
    const callbacks = new Map<Element, (isIntersecting: boolean) => void>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) callbacks.get(entry.target)?.(entry.isIntersecting);
      },
      { rootMargin },
    );
    entry = { observer, callbacks };
    sharedObservers.set(rootMargin, entry);
  }
  return entry;
}

// Reports whether the element intersects the window, grown or shrunk by
// rootMargin: once at the start, then on each change. Returns the way to stop.
export function watchIntersection(
  element: Element,
  rootMargin: string,
  onChange: (isIntersecting: boolean) => void,
): () => void {
  const { observer, callbacks } = getSharedObserver(rootMargin);
  callbacks.set(element, onChange);
  observer.observe(element);
  return () => {
    observer.unobserve(element);
    callbacks.delete(element);
  };
}
