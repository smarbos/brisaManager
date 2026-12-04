import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, ReservationEventType, WhatsappMessage, WhatsappMessageKind } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ReservationEventsService } from '../reservation-events/reservation-events.service';
import { REJECTED_STATUS } from './whatsapp-message-status';
import { TemplateMessage } from './whatsapp-templates';
import type { WhatsappSendOutcome } from './whatsapp-delivery.service';

const DEFAULT_SEND_DELAY_MS = 5 * 60 * 1000;

// Our own statuses for a message still in the outbox; Twilio's take over once it's sent.
// Deliberately not Twilio's own "scheduled"/"sending"/"canceled", which mean something else.
export const PENDING_STATUS = 'pending';
export const DISPATCHING_STATUS = 'dispatching';
export const ABORTED_STATUS = 'aborted';

export const KIND_LABELS: Record<WhatsappMessageKind, string> = {
  CHECKIN_LINK: 'Link de check-in',
  RESERVATION_REMINDER: 'Recordatorio de reserva',
  DEPOSIT_REMINDER: 'Recordatorio de pago',
};

// Read at call time so WHATSAPP_SEND_DELAY_MS can be changed per environment (and per test).
export function whatsappSendDelayMs(): number {
  const configured = Number(process.env.WHATSAPP_SEND_DELAY_MS);
  return process.env.WHATSAPP_SEND_DELAY_MS && Number.isFinite(configured) && configured >= 0
    ? configured
    : DEFAULT_SEND_DELAY_MS;
}

export interface ScheduleInput {
  reservationId: string;
  kind: WhatsappMessageKind;
  phone: string;
  message: TemplateMessage;
  // "Enviar pedido de pago por WhatsApp", as opposed to the daily reminder of the same kind.
  staffRequested?: boolean;
}

export interface ScheduledWhatsapp {
  id: string;
  kind: WhatsappMessageKind;
  status: string;
  sendAt: Date | null;
}

// Per message kind: the reservation timestamp stamped once it actually goes out, and the events
// recorded when it's sent or fails (the daily reminders record none, as before the outbox).
function sendEffects(entry: WhatsappMessage): {
  sentAtField: 'confirmationWhatsappSentAt' | 'reservationReminderSentAt' | 'depositReminderSentAt';
  events?: { sent: ReservationEventType; failed: ReservationEventType };
} {
  switch (entry.kind) {
    case 'CHECKIN_LINK':
      return {
        sentAtField: 'confirmationWhatsappSentAt',
        events: { sent: 'INITIAL_WHATSAPP_SENT', failed: 'INITIAL_WHATSAPP_FAILED' },
      };
    case 'RESERVATION_REMINDER':
      return { sentAtField: 'reservationReminderSentAt' };
    case 'DEPOSIT_REMINDER':
      return {
        sentAtField: 'depositReminderSentAt',
        events: entry.staffRequested ? { sent: 'PAYMENT_REQUEST_SENT', failed: 'PAYMENT_REQUEST_FAILED' } : undefined,
      };
  }
}

// Every WhatsApp message to a guest waits here before it's sent, like emails do (see
// EmailOutboxService): it's stored as "pending" with what to send, WhatsappDispatcherService
// sends it once sendAt passes, and until then staff can cancel it from the reservation.
@Injectable()
export class WhatsappOutboxService {
  private readonly logger = new Logger(WhatsappOutboxService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly eventsService: ReservationEventsService,
  ) {}

  // Never throws: returns null when the message couldn't even be stored (logged).
  async schedule(input: ScheduleInput): Promise<WhatsappMessage | null> {
    const { message } = input;
    try {
      const entry = await this.prisma.whatsappMessage.create({
        data: {
          reservationId: input.reservationId,
          kind: input.kind,
          status: PENDING_STATUS,
          to: input.phone,
          // Without a configured template SID the equivalent freeform text goes instead, which
          // is what works on the Twilio Sandbox and in local dev.
          ...(message.templateSid
            ? { contentSid: message.templateSid, contentVariables: JSON.stringify(message.variables) }
            : { body: message.fallbackBody }),
          staffRequested: input.staffRequested ?? false,
          sendAt: new Date(Date.now() + whatsappSendDelayMs()),
        },
      });
      await this.eventsService.record(input.reservationId, 'WHATSAPP_SCHEDULED', KIND_LABELS[input.kind]);
      return entry;
    } catch (error) {
      this.logger.error(
        `Failed to schedule WhatsApp ${input.kind} for ${input.reservationId}: ${(error as Error).message}`,
      );
      return null;
    }
  }

  // Whether a message of this kind is still waiting (or going out) for the reservation — staff
  // can't queue a second one on top of it.
  async hasPending(reservationId: string, kind: WhatsappMessageKind): Promise<boolean> {
    const count = await this.prisma.whatsappMessage.count({
      where: { reservationId, kind, status: { in: [PENDING_STATUS, DISPATCHING_STATUS] } },
    });
    return count > 0;
  }

  // The reservation's messages still in the outbox, oldest first — what the admin can cancel.
  pendingFor(reservationId: string): Promise<ScheduledWhatsapp[]> {
    return this.prisma.whatsappMessage.findMany({
      where: { reservationId, status: { in: [PENDING_STATUS, DISPATCHING_STATUS] } },
      orderBy: { sendAt: 'asc' },
      select: { id: true, kind: true, status: true, sendAt: true },
    });
  }

  // Only a still-waiting message can be cancelled. Conditional on "pending", so a dispatcher
  // claiming it at the same moment and this can't both win.
  async abort(id: string): Promise<WhatsappMessage> {
    const entry = await this.prisma.whatsappMessage.findUnique({ where: { id } });
    if (!entry) {
      throw new NotFoundException(`WhatsApp message ${id} not found`);
    }
    const { count } = await this.prisma.whatsappMessage.updateMany({
      where: { id, status: PENDING_STATUS },
      data: { status: ABORTED_STATUS, abortedAt: new Date() },
    });
    if (count === 0) {
      throw new ConflictException('Este WhatsApp ya no está programado: no se puede cancelar.');
    }
    await this.eventsService.record(entry.reservationId, 'WHATSAPP_ABORTED', KIND_LABELS[entry.kind]);
    return (await this.prisma.whatsappMessage.findUnique({ where: { id } })) as WhatsappMessage;
  }

  // Records what Twilio answered for a claimed ("dispatching") message, then its effects on the
  // reservation. Never throws. If Twilio accepted it but recording that fails, the message is
  // left "dispatching" rather than marked failed, so nobody resends a message that went out.
  async recordDelivery(entry: WhatsappMessage, outcome: WhatsappSendOutcome): Promise<void> {
    try {
      await this.prisma.whatsappMessage.update({
        where: { id: entry.id },
        data: outcome.accepted
          ? { status: outcome.status, twilioSid: outcome.twilioSid, sentAt: new Date() }
          : { status: REJECTED_STATUS, errorCode: outcome.errorCode, errorMessage: outcome.errorMessage },
      });
    } catch (error) {
      this.logger.error(
        `WhatsApp ${entry.id} (${entry.kind}) ${outcome.accepted ? 'was sent' : 'failed'} but recording it failed: ${(error as Error).message}`,
      );
      return;
    }

    try {
      const effects = sendEffects(entry);
      if (outcome.accepted) {
        await this.prisma.reservation.update({
          where: { id: entry.reservationId },
          data: { [effects.sentAtField]: new Date() } as Prisma.ReservationUpdateInput,
        });
        if (effects.events) await this.eventsService.record(entry.reservationId, effects.events.sent);
      } else if (effects.events) {
        await this.eventsService.record(entry.reservationId, effects.events.failed, outcome.errorMessage);
      }
    } catch (error) {
      this.logger.error(`Effects for WhatsApp ${entry.id} (${entry.kind}) failed: ${(error as Error).message}`);
    }
  }
}
