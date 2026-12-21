// Option cards (deal field sketch_options) are stale once the customer has
// asked for a change AFTER the cards were set: the next sketch she gets is one
// design, so her link must open the one-sketch Approve page.
//
// The customer's own Request revision tap, Brian's revision step and the staff
// Remove buttons all erase the cards. This is the net under them, for a status
// changed by hand in HubSpot or any door added later (Banko 11130, Dec 2026).
// Cards Erica sets AFTER the change request are a new round and stay.
// An approval newer than the cards makes them leftovers too: an approved
// sketch has nothing left to pick.
//
// Histories are HubSpot propertiesWithHistory lists (any order).
export function optionsAreStale(optionsHistory, statusHistory) {
  const newest = (list, pick) => (Array.isArray(list) ? list : [])
    .filter(pick)
    .map((h) => Date.parse(h.timestamp))
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => b - a)[0];
  const lastSet = newest(optionsHistory, (h) => String((h && h.value) || '').trim());
  const lastAsk = newest(statusHistory, (h) => h && (h.value === 'Revision Requested' || h.value === 'Approved' || h.value === 'Yes'));
  if (lastSet === undefined || lastAsk === undefined) return false;
  return lastAsk > lastSet;
}

// The trail of the cards, for the people deciding what to do with them: when
// they were last set, and how many sketches went out after that. One sketch
// after = the sketch they were made for. Two or more = a newer sketch replaced
// it, so the cards are most likely leftovers. null when the history has no cards.
export function optionsTrail(optionsHistory, statusHistory) {
  const times = (list, pick) => (Array.isArray(list) ? list : [])
    .filter(pick)
    .map((h) => Date.parse(h.timestamp))
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => b - a);
  const setAt = times(optionsHistory, (h) => String((h && h.value) || '').trim())[0];
  if (setAt === undefined) return null;
  const sends = times(statusHistory, (h) => h && (h.value === 'Submitted' || h.value === 'Revision Submitted')).filter((t) => t > setAt);
  return {
    setAt: new Date(setAt).toISOString(),
    sketchesSentAfter: sends.length,
    lastSentAt: sends.length ? new Date(sends[0]).toISOString() : null,
  };
}
