import { formatLateCheckOut } from '../lib/date';
import { GuestReservation } from './types';

// The day the guest actually leaves, as "YYYY-MM-DD": the late check-out's day when it's later
// than checkOut, else checkOut (a stale late check-out from before checkOut is ignored).
export function departureDayKey(reservation: Pick<GuestReservation, 'checkOut' | 'lateCheckOutAt'>): string {
  const checkOut = reservation.checkOut.slice(0, 10);
  const lateDay = reservation.lateCheckOutAt?.slice(0, 10);
  return lateDay && lateDay > checkOut ? lateDay : checkOut;
}

// Shown wherever the guest sees their check-out date.
export function LateCheckOutNote({ reservation }: { reservation: GuestReservation }) {
  const late = reservation.lateCheckOutAt;
  if (!late || late.slice(0, 10) < reservation.checkOut.slice(0, 10)) return null;
  return (
    <p className="col-span-2 rounded-lg bg-accent/10 px-3 py-2 text-sm text-heading">
      Tenés un <strong>late check-out</strong> programado para el <strong>{formatLateCheckOut(late)}</strong>.
    </p>
  );
}
