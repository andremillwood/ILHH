export const december10 = { id: 48, date: "2026-12-10" } as const;
export const december17 = { id: 49, date: "2026-12-17" } as const;
export const christmasEve = { id: 50, date: "2026-12-24" } as const;
export const newYearsEve = { id: 51, date: "2026-12-31", gate: 2000, freeRsvpUntil: "10 p.m." } as const;
export const MAX_NYE_PARTY_SIZE = 6;
export const nyeAdmissionCopy = "Free before 10 p.m. with confirmed complimentary RSVP · J$2,000 at the gate otherwise";

export function isHolidayEvent(event: { id: number; event_date: string }) {
  return (event.id === christmasEve.id && event.event_date === christmasEve.date)
    || isNewYearsEve(event);
}

export function isNewYearsEve(event: { id: number; event_date: string }) {
  return event.id === newYearsEve.id && event.event_date === newYearsEve.date;
}

export function isHolidayEventId(id: number) {
  return id === christmasEve.id || id === newYearsEve.id;
}

export const christmasEveLineup = [
  { id: -5001, dj_name: "Blaxxtar", dj_description: "As Santa Claus", is_resident: 0 },
];

export function isDecember10(event: { id: number; event_date: string }) {
  return event.id === december10.id && event.event_date === december10.date;
}

// These exact event IDs have their own admission terms, not generic table perks.
export function usesSpecialAdmissionId(id: number) {
  return id === december10.id || isHolidayEventId(id);
}
