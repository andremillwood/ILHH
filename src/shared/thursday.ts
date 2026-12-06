// Calendar calculations are Jamaica-local, even when a guest is abroad.
const dateFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Jamaica', year: 'numeric', month: '2-digit', day: '2-digit' });
export function currentOrNextThursday(now = new Date()) {
  const parts = Object.fromEntries(dateFormat.formatToParts(now).map(({ type, value }) => [type, value]));
  const noon = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), 12));
  noon.setUTCDate(noon.getUTCDate() + (4 - noon.getUTCDay() + 7) % 7);
  return noon.toISOString().slice(0, 10);
}
type WeeklyEvent = { id: number; title: string; event_date: string; sub_theme?: string | null };
export function findThursdayEdition<T extends WeeklyEvent>(rows: T[], date: string) {
  const matching = rows.filter(row => row.event_date === date && /(?:^ilhh\b|\bi (?:luv|love) hip[ -]?hop\b)/i.test(row.title));
  const confirmed = matching.filter(row => row.title.trim().toLowerCase() !== 'ilhh weekly');
  return confirmed.length === 1 ? confirmed[0] : null;
}
type Links = { rsvpUrl: string | null; tableUrl: string | null };
const CLOSED: Links = { rsvpUrl: null, tableUrl: null };
function validDestination(candidate: unknown): string | null {
  if (typeof candidate !== 'string') return null;
  try {
    const link = new URL(candidate);
    return link.protocol === 'https:' && !link.username && !link.password ? link.href : null;
  } catch { return null; }
}
export function configuredThursdayLinks(raw: string | undefined, event: WeeklyEvent, now = new Date()): Links {
  if (!raw || event.event_date !== currentOrNextThursday(now) || event.title.trim().toLowerCase() === 'ilhh weekly') return CLOSED;
  try {
    const settings = JSON.parse(raw)?.[event.event_date];
    if (!settings || settings.eventId !== event.id || typeof settings.closesAt !== 'string'
      || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?-05:00$/.test(settings.closesAt)
      || settings.closesAt.slice(0, 10) > event.event_date
      || !(Date.parse(settings.closesAt) > now.getTime())) return CLOSED;
    return { rsvpUrl: validDestination(settings.rsvpUrl), tableUrl: validDestination(settings.tableUrl) };
  } catch { return CLOSED; }
}
