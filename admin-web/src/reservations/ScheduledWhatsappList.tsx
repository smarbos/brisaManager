import { useEffect, useState } from 'react';
import { abortWhatsappMessage } from '../api/reservations';
import { ApiError } from '../api/client';
import { Alert, Button } from '../ui';
import { sendCountdown } from '../lib/countdown';
import { whatsappKindTitle } from '../lib/labels';
import { ScheduledWhatsappMessage } from './types';

// The API's 409/404 bodies are Nest's JSON error ({ message }); show that, not raw JSON.
function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    try {
      const body = JSON.parse(error.message) as { message?: string | string[] };
      if (body.message) return Array.isArray(body.message) ? body.message.join(' ') : body.message;
    } catch {
      // Not JSON — fall through to the generic message.
    }
  }
  return 'No se pudo cancelar el WhatsApp. Por favor, intentá de nuevo.';
}

interface ScheduledWhatsappListProps {
  messages: ScheduledWhatsappMessage[];
  // Called after a cancel so the parent reloads the reservation.
  onChanged: () => void;
}

// WhatsApp messages waiting their 5 minutes before going out, each with "Cancelar envío" — the
// same chance to catch a mistake (wrong phone, wrong reservation) that emails get.
export function ScheduledWhatsappList({ messages, onChanged }: ScheduledWhatsappListProps) {
  const [now, setNow] = useState(() => Date.now());
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Keeps the "Se envía en m:ss" countdowns ticking.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  async function abort(id: string) {
    setError(null);
    setPending(id);
    try {
      await abortWhatsappMessage(id);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(null);
      // Reloaded either way: on a conflict it already went out, and the page should show that.
      onChanged();
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {error && <Alert>{error}</Alert>}
      <ul className="flex flex-col gap-2">
        {messages.map((message) => (
          <li
            key={message.id}
            data-testid={`scheduled-whatsapp-${message.id}`}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warning-bg px-3 py-2"
          >
            <p className="text-sm text-text">
              <span className="font-medium">{whatsappKindTitle(message.kind)}</span>
              {' · '}
              {message.status === 'pending' ? sendCountdown(message.sendAt, now) : 'Enviándose…'}
            </p>
            {message.status === 'pending' && (
              <Button
                type="button"
                variant="danger"
                loading={pending === message.id}
                onClick={() => abort(message.id)}
              >
                Cancelar envío
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
