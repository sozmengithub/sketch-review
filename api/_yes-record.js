// A sketch yes that Erica or Scott recorded FOR the customer (by email, text,
// a call, in person) is saved on the order as sketch_yes_record: JSON with
// who, how, when (written by intake-form's "Customer said yes" page). This
// page must then say who approved, never leave her wondering why there is no
// button (Scott, Dec 25 2026). Same rule as intake-form lib/sketch-yes-record.js.
const HOWS = new Set(['page', 'email', 'text', 'call', 'in_person']);
const FROM = { in_person: ', after you said yes in person', text: ', from your text', email: ', from your email', call: ', after your call with us' };

export function parseYesRecord(raw) {
  try {
    const r = JSON.parse(String(raw || ''));
    if (!r || !r.by || !Number.isFinite(Date.parse(r.at))) return null;
    return { by: String(r.by), how: HOWS.has(r.how) ? r.how : '', at: String(r.at) };
  } catch { return null; }
}

// The newest time the sketch became approved, from HubSpot's change list.
export function lastApprovedAt(history) {
  const rows = (history || []).filter((h) => h && /^(approved|yes)$/i.test(String(h.value || '').trim()))
    .map((h) => Date.parse(h.timestamp)).filter(Number.isFinite).sort((a, b) => a - b);
  return rows.length ? rows[rows.length - 1] : NaN;
}

// The sentence for the approved page, or '' when the record is missing, junk,
// or belongs to an older approval (she approved herself since).
export function yesRecordLine(raw, history) {
  const rec = parseYesRecord(raw);
  const at = lastApprovedAt(history);
  if (!rec || !Number.isFinite(at) || Math.abs(Date.parse(rec.at) - at) > 30 * 60 * 1000) return '';
  const d = new Date(rec.at);
  const day = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric' }).format(d);
  const time = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' }).format(d);
  return `${rec.by} recorded your yes for you on ${day} at ${time}${FROM[rec.how] || ''}. There is nothing more for you to do on this page.`;
}
