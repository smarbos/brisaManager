// A late check-out is the day and time a guest actually leaves, agreed on top of the booked
// checkOut. It's wall-clock time at the property, carried as "YYYY-MM-DDTHH:mm" (what the admin
// form's <input type="datetime-local"> sends) and stored with UTC components, the same way
// checkIn/checkOut store a calendar date as midnight UTC: "2026-12-01T15:00" is stored as
// 2026-12-01T15:00:00.000Z and always reads back as 15:00, whatever timezone reads it.

export const LATE_CHECK_OUT_PATTERN = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;

export const LATE_CHECK_OUT_FORMAT_MESSAGE = 'El late check-out tiene que tener fecha y hora (AAAA-MM-DDTHH:mm).';
export const LATE_CHECK_OUT_BEFORE_CHECK_OUT_MESSAGE = 'El late check-out no puede ser antes del día de check-out.';

// null when the value isn't a real date and time (e.g. February 30th).
export function parseLateCheckOut(value: string): Date | null {
  if (!LATE_CHECK_OUT_PATTERN.test(value)) return null;
  const date = new Date(`${value}:00.000Z`);
  // Date rolls an impossible day over into the next month instead of failing.
  return !isNaN(date.getTime()) && date.toISOString().slice(0, 16) === value ? date : null;
}

// The late check-out may be later the same day as checkOut, or on a later day, never earlier.
export function isLateCheckOutBeforeCheckOut(lateCheckOut: Date, checkOut: Date): boolean {
  return lateCheckOut.toISOString().slice(0, 10) < checkOut.toISOString().slice(0, 10);
}

// "2026-12-01 15:00", for the change history.
export function formatLateCheckOut(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 16).replace('T', ' ') : null;
}

// "01/12/2026 15:00", for people reading it elsewhere (the Google Calendar event).
export function formatLateCheckOutForPeople(value: Date): string {
  const [date, time] = value.toISOString().slice(0, 16).split('T');
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year} ${time}`;
}

// The day the guest actually leaves, as midnight UTC: the late check-out's day when it's later
// than checkOut, else checkOut. Never earlier than checkOut (a stale late check-out from before a
// changed checkOut is ignored).
export function departureDay(checkOut: Date, lateCheckOutAt: Date | null | undefined): Date {
  if (!lateCheckOutAt) return checkOut;
  const lateDay = new Date(`${lateCheckOutAt.toISOString().slice(0, 10)}T00:00:00.000Z`);
  return lateDay > checkOut ? lateDay : checkOut;
}

// How a check-out reads anywhere a person sees it: "07/12/2026", or with a late check-out
// "08/12/2026 a las 15:00 (late check-out)". A stale one from before checkOut is ignored.
export function formatCheckOutForPeople(checkOut: Date, lateCheckOutAt: Date | null | undefined): string {
  const [year, month, day] = checkOut.toISOString().slice(0, 10).split('-');
  const plain = `${day}/${month}/${year}`;
  if (!lateCheckOutAt || isLateCheckOutBeforeCheckOut(lateCheckOutAt, checkOut)) return plain;
  const [date, time] = formatLateCheckOutForPeople(lateCheckOutAt).split(' ');
  return `${date} a las ${time} (late check-out)`;
}
