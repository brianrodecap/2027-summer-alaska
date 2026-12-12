import { readJson, safeSetItem } from './safeStorage';

// The warnings a reader swiped away in Trip mode, kept per device and trip so a
// reload doesn't bring them back. An entry is the day it was on and the item's key
// (attention.ts), so a note that appears on several days is put away on one only. One
// that matches nothing any more is ignored where it is read.
const storageKey = (slug: string) => `dismissed:${slug}`;

export const dismissalKey = (date: string, itemKey: string) => `${date}|${itemKey}`;

// What is left once the day's own are brought back.
export const clearDay = (keys: ReadonlySet<string>, date: string): Set<string> =>
  new Set([...keys].filter((key) => !key.startsWith(dismissalKey(date, ''))));

const isKeys = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string');

export function getDismissed(slug: string, storage?: Storage): Set<string> {
  return new Set(readJson(storageKey(slug), isKeys, [], storage));
}

export function setDismissed(slug: string, keys: ReadonlySet<string>, storage?: Storage): void {
  safeSetItem(storageKey(slug), JSON.stringify([...keys]), storage);
}
