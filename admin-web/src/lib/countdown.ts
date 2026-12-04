// "Se envía en 4:59" for something waiting in an outbox (emails, WhatsApp) until `sendAt`.
export function sendCountdown(sendAt: string, now: number): string {
  const remainingMs = new Date(sendAt).getTime() - now;
  if (remainingMs <= 0) return 'Se envía en instantes';
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `Se envía en ${minutes}:${String(seconds).padStart(2, '0')}`;
}
