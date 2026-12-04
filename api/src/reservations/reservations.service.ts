import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReservationEventsService } from '../reservation-events/reservation-events.service';
import { EmailService } from '../email/email.service';
import { ReservationConfirmationService } from '../reservation-confirmation/reservation-confirmation.service';
import { GoogleCalendarPushService } from '../google-calendar/google-calendar-push.service';
import { GuestsService } from '../guests/guests.service';
import { WhatsappOutboxService } from '../whatsapp/whatsapp-outbox.service';
import { WhatsappDeliveryService } from '../whatsapp/whatsapp-delivery.service';
import { computeWhatsappIssues } from '../whatsapp/whatsapp-issues';
import { checkinLinkMessage, depositReminderMessage } from '../whatsapp/whatsapp-templates';
import { normalizePhoneForWhatsapp } from '../whatsapp/phone-normalizer';
import { diffReservationFields, reservationFieldLabel } from './reservation-field-changes';
import { defaultPaymentRequests } from './payment-requests';
import {
  LATE_CHECK_OUT_BEFORE_CHECK_OUT_MESSAGE,
  LATE_CHECK_OUT_FORMAT_MESSAGE,
  isLateCheckOutBeforeCheckOut,
  parseLateCheckOut,
} from './late-check-out';
import { CreateReservationDto, GUEST_CONTACT_REQUIRED_MESSAGE } from './dto/create-reservation.dto';
import { UpdateReservationDto } from './dto/update-reservation.dto';
import { QueryReservationDto } from './dto/query-reservation.dto';
import { Reservation } from '@prisma/client';
import { DocumentCryptoService, EncodedDocument } from '../guest-documents/document-crypto.service';
import { NormalizedDocument } from '../guest-documents/guest-documents';

const NO_DOCUMENT = { documentType: null, documentCountry: null, documentNumberEncrypted: null, documentHash: null };

type DocumentFields = Pick<CreateReservationDto, 'documentType' | 'documentCountry' | 'documentNumber'>;

// Splits the staff form's document group off the DTO, so the rest can be spread into Prisma.
function splitDocumentFields<T extends DocumentFields>(dto: T) {
  const { documentType, documentCountry, documentNumber, ...rest } = dto;
  return { document: { documentType, documentCountry, documentNumber }, rest };
}

@Injectable()
export class ReservationsService {
  private readonly logger = new Logger(ReservationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly eventsService: ReservationEventsService,
    private readonly emailService: EmailService,
    private readonly confirmationService: ReservationConfirmationService,
    private readonly googleCalendarPushService: GoogleCalendarPushService,
    private readonly guestsService: GuestsService,
    private readonly whatsappOutbox: WhatsappOutboxService,
    private readonly whatsappDeliveryService: WhatsappDeliveryService,
    private readonly documentCrypto: DocumentCryptoService,
  ) {}

  // null when the form left the document empty. Throws the same Spanish 400 as check-in.
  private normalizeStaffDocument(fields: DocumentFields): NormalizedDocument | null {
    if (!fields.documentNumber) {
      return null;
    }
    return this.documentCrypto.normalize({
      type: fields.documentType ?? 'DNI',
      country: fields.documentCountry,
      number: fields.documentNumber,
    });
  }

  // The reservation's document, for the guest sync — null if it has none or it can't be read.
  private storedDocument(reservation: Reservation): NormalizedDocument | null {
    try {
      return this.documentCrypto.decode(reservation);
    } catch {
      return null;
    }
  }

  private validateDates(checkIn: string, checkOut: string) {
    if (new Date(checkOut) <= new Date(checkIn)) {
      throw new BadRequestException('checkOut must be after checkIn');
    }
  }

  // The late check-out an edit or a new reservation ends up with: undefined leaves it as it is,
  // null clears it. Throws a 400 when it's not a real date and time, or when its day is before
  // the check-out the reservation ends up with (including when only checkOut moved past it).
  private resolveLateCheckOut(
    value: string | null | undefined,
    current: Date | null,
    checkOut: Date,
  ): Date | null | undefined {
    if (value === undefined && !current) return undefined;
    const lateCheckOut = value === undefined ? current : value === null ? null : parseLateCheckOut(value);
    if (value && !lateCheckOut) {
      throw new BadRequestException(LATE_CHECK_OUT_FORMAT_MESSAGE);
    }
    if (lateCheckOut && isLateCheckOutBeforeCheckOut(lateCheckOut, checkOut)) {
      throw new BadRequestException(LATE_CHECK_OUT_BEFORE_CHECK_OUT_MESSAGE);
    }
    return value === undefined ? undefined : lateCheckOut;
  }

  async create(dto: CreateReservationDto, actor?: string | null) {
    this.validateDates(dto.checkIn, dto.checkOut);
    const lateCheckOutAt = this.resolveLateCheckOut(dto.lateCheckOutAt, null, new Date(dto.checkOut)) ?? null;
    const { notifyGuest = true, ...reservationFields } = dto;
    const { document: documentFields, rest } = splitDocumentFields(reservationFields);
    const document = this.normalizeStaffDocument(documentFields);

    const reservation = await this.prisma.reservation.create({
      data: {
        ...defaultPaymentRequests(dto.source),
        ...rest,
        ...(document ? this.documentCrypto.encode(document) : {}),
        checkIn: new Date(dto.checkIn),
        checkOut: new Date(dto.checkOut),
        lateCheckOutAt,
        externalReference: dto.externalReference?.trim() ? dto.externalReference.trim() : null,
      },
    });

    await this.eventsService.record(
      reservation.id,
      'RESERVATION_CREATED',
      notifyGuest ? 'Creada manualmente por el personal' : 'Creada manualmente por el personal, sin notificar al huésped',
    );

    if (notifyGuest && reservation.guestEmail) {
      await this.sendInitialEmail(reservation);
    }

    // Awaited like the email above (rather than fire-and-forget), so its event row is
    // written before the response — same reason the email is.
    if (notifyGuest && reservation.guestPhone) {
      await this.sendInitialWhatsapp(reservation);
    }

    // Fire-and-forget: pushReservation never throws (all failures are caught and logged
    // internally), but it makes a network round-trip to Google with no timeout — awaiting it
    // would needlessly hold the HTTP response open on every reservation create.
    void this.googleCalendarPushService.pushReservation(reservation);

    if (reservation.guestEmail || reservation.guestPhone || document) {
      void this.guestsService.syncFromReservation(reservation.id, {
        email: reservation.guestEmail,
        name: reservation.guestName,
        phone: reservation.guestPhone,
        guestId: reservation.guestId,
        actor,
        document,
      });
    }

    return reservation;
  }

  // Public (not just used internally by create()) so ChannelImportService can send the
  // same confirmation email once a scraped reservation's core fields are all verified,
  // and so resendInitialEmail() below can retry it on demand. Returns whether the email was
  // queued — it goes out after the outbox's 5-minute wait (and can be aborted until then);
  // confirmationEmailSentAt and INITIAL_EMAIL_SENT/FAILED are recorded by EmailSenderService
  // when it actually sends. Fire-and-forget callers (`void this.sendInitialEmail(...)`) simply
  // discard the result.
  async sendInitialEmail(reservation: Reservation): Promise<boolean> {
    const confirmationUrl = `${process.env.GUEST_WEB_ORIGIN}/r/${reservation.confirmationToken}`;

    try {
      await this.emailService.sendInitialConfirmationEmail(
        reservation.guestEmail as string,
        reservation.guestName,
        confirmationUrl,
        reservation.id,
      );
      await this.eventsService.record(reservation.id, 'INITIAL_EMAIL_QUEUED');
      return true;
    } catch (error) {
      await this.eventsService.record(reservation.id, 'INITIAL_EMAIL_FAILED', (error as Error).message);
      await this.emailService.sendAlert(
        'Falló el email de confirmación inicial',
        `Se creó la reserva ${reservation.id} para ${reservation.guestName} pero no se pudo preparar el email de confirmación inicial: ${(error as Error).message}`,
      );
      return false;
    }
  }

  // Explicit staff-triggered retry — unlike the automatic send in create()/channel-import,
  // this always attempts the send regardless of whether one was already tried, since a
  // prior failure (e.g. an unverified sender domain) may since have been fixed.
  async resendInitialEmail(id: string): Promise<{ sent: boolean; reservation: Reservation }> {
    const reservation = await this.findOne(id);
    if (!reservation.guestEmail) {
      throw new BadRequestException('This reservation has no guest email to send to');
    }

    const sent = await this.sendInitialEmail(reservation);
    return { sent, reservation: await this.findOne(id) };
  }

  // The same guest link as sendInitialEmail(), over WhatsApp, using the Meta-approved
  // `checkin_link` template (see whatsapp-templates.ts). Public so ChannelImportService can
  // queue it for imported reservations and sendInitialWhatsappById() can retry on demand.
  // It's queued, not sent: it waits 5 minutes in the WhatsApp outbox, where staff can cancel it,
  // and the "sent" stamp and event come when it actually goes out (WhatsappOutboxService).
  // Never rejects — channel-import calls it fire-and-forget — and returns whether it was queued.
  // A failure is recorded as a reservation event, without a staff alert email: WhatsApp is
  // an additional channel, same handling as the daily reminders.
  async sendInitialWhatsapp(reservation: Reservation): Promise<boolean> {
    try {
      const phone = reservation.guestPhone as string;
      if (!normalizePhoneForWhatsapp(phone)) {
        await this.eventsService.record(
          reservation.id,
          'INITIAL_WHATSAPP_FAILED',
          `El teléfono "${phone}" no es un número válido para WhatsApp`,
        );
        // Tracked like any other rejected send, so the admin list flags it too.
        await this.whatsappDeliveryService.recordSend(
          { reservationId: reservation.id, kind: 'CHECKIN_LINK' },
          { accepted: false, errorCode: null, errorMessage: 'Teléfono inválido para WhatsApp' },
        );
        return false;
      }

      const queued = await this.whatsappOutbox.schedule({
        reservationId: reservation.id,
        kind: 'CHECKIN_LINK',
        phone,
        message: checkinLinkMessage(reservation),
      });
      if (!queued) {
        await this.eventsService.record(
          reservation.id,
          'INITIAL_WHATSAPP_FAILED',
          'El mensaje no se pudo programar (ver los logs del API)',
        );
        return false;
      }
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to queue the check-in link over WhatsApp for ${reservation.id}: ${(error as Error).message}`,
      );
      return false;
    }
  }

  // Explicit staff-triggered send/resend — always queues it, even if one already went out, but
  // not on top of one still waiting.
  async sendInitialWhatsappById(id: string): Promise<{ sent: boolean; reservation: Reservation }> {
    const reservation = await this.findOne(id);
    if (!reservation.guestPhone) {
      throw new BadRequestException('This reservation has no guest phone to send to');
    }
    await this.assertNoPendingWhatsapp(id, 'CHECKIN_LINK');

    const sent = await this.sendInitialWhatsapp(reservation);
    return { sent, reservation: await this.findOne(id) };
  }

  // Staff-triggered: asks the guest for the payment over WhatsApp, with the same template as the
  // daily payment reminder (it links to the guest page, which shows the bank details). Turning
  // "ask for payment" on never sends anything by itself — this does. Once it goes out it counts
  // as that reminder, so the daily job doesn't repeat it. Queued like every WhatsApp message.
  async sendPaymentRequest(id: string): Promise<{ sent: boolean; reservation: Reservation }> {
    const reservation = await this.findOne(id);
    if (!reservation.guestPhone) {
      throw new BadRequestException('This reservation has no guest phone to send to');
    }
    if (!reservation.askForPayment || reservation.confirmationPaymentReceivedAt) {
      throw new BadRequestException('This reservation has no payment to ask for');
    }
    if (reservation.status === 'CANCELLED' || reservation.status === 'COMPLETED') {
      throw new BadRequestException('This reservation is no longer active');
    }
    await this.assertNoPendingWhatsapp(id, 'DEPOSIT_REMINDER');

    const queued = await this.whatsappOutbox.schedule({
      reservationId: id,
      kind: 'DEPOSIT_REMINDER',
      phone: reservation.guestPhone,
      message: depositReminderMessage(reservation),
      staffRequested: true,
    });
    if (!queued) {
      await this.eventsService.record(id, 'PAYMENT_REQUEST_FAILED', 'El mensaje no se pudo programar (ver los logs del API)');
    }
    return { sent: queued !== null, reservation: await this.findOne(id) };
  }

  private async assertNoPendingWhatsapp(id: string, kind: 'CHECKIN_LINK' | 'DEPOSIT_REMINDER'): Promise<void> {
    if (await this.whatsappOutbox.hasPending(id, kind)) {
      throw new ConflictException('Ya hay un WhatsApp de este tipo programado: cancelalo o esperá a que se envíe.');
    }
  }

  // Each reservation carries `whatsappIssues`: the WhatsApp messages whose latest send was
  // rejected or undelivered and still matter — what the list's warning icon shows.
  async findAll(query: QueryReservationDto) {
    const reservations = await this.prisma.reservation.findMany({
      where: {
        source: query.source,
        ...(query.status?.length ? { status: { in: query.status } } : {}),
      },
      orderBy: { checkIn: 'desc' },
    });

    const latest = await this.whatsappDeliveryService.latestByReservation(reservations.map((r) => r.id));
    const now = new Date();
    return reservations.map((reservation) => ({
      ...reservation,
      whatsappIssues: computeWhatsappIssues(reservation, latest.get(reservation.id) ?? [], now),
    }));
  }

  // The staff detail view: findOne() plus WhatsApp delivery state — the latest send of each
  // message kind, and the subset still worth flagging. Separate from findOne() so the many
  // internal callers keep getting a plain Reservation.
  async findOneWithWhatsappStatus(id: string) {
    const reservation = await this.findOne(id);
    const whatsappMessages = (await this.whatsappDeliveryService.latestByReservation([id])).get(id) ?? [];
    const scheduledWhatsappMessages = await this.whatsappOutbox.pendingFor(id);
    // Marketing consent belongs to the guest, but staff look for it on the reservation too.
    const guest = reservation.guestId
      ? await this.prisma.guest.findUnique({ where: { id: reservation.guestId }, select: { marketingConsentAt: true } })
      : null;
    return {
      guestMarketingConsentAt: guest?.marketingConsentAt ?? null,
      // The only staff reservation response that carries the decrypted document.
      ...this.documentCrypto.toDetailView(reservation),
      whatsappMessages,
      // Still waiting in the outbox (or going out right now): what staff can cancel.
      scheduledWhatsappMessages,
      whatsappIssues: computeWhatsappIssues(reservation, whatsappMessages),
    };
  }

  async findOne(id: string) {
    const reservation = await this.prisma.reservation.findUnique({ where: { id } });
    if (!reservation) {
      throw new NotFoundException(`Reservation ${id} not found`);
    }
    return reservation;
  }

  async update(id: string, dto: UpdateReservationDto, actor?: string | null) {
    const existing = await this.findOne(id);
    const { document: documentFields, rest } = splitDocumentFields(dto);
    const documentData = this.documentUpdate(existing, documentFields);

    if (dto.checkIn && dto.checkOut) {
      this.validateDates(dto.checkIn, dto.checkOut);
    }
    const lateCheckOutAt = this.resolveLateCheckOut(
      dto.lateCheckOutAt,
      existing.lateCheckOutAt,
      dto.checkOut ? new Date(dto.checkOut) : existing.checkOut,
    );

    // "At least one way to reach the guest" is checked on the result of an edit that touches
    // the email or phone (whatever it sets, else what's already stored). An edit that leaves
    // them alone isn't blocked, so a reservation imported without either (Booking.com/Airbnb)
    // can still have its dates or amount corrected.
    const touchesContact = dto.guestEmail !== undefined || dto.guestPhone !== undefined;
    const resultingEmail = dto.guestEmail !== undefined ? dto.guestEmail : existing.guestEmail;
    const resultingPhone = dto.guestPhone !== undefined ? dto.guestPhone : existing.guestPhone;
    if (touchesContact && !resultingEmail && !resultingPhone) {
      throw new BadRequestException(GUEST_CONTACT_REQUIRED_MESSAGE);
    }

    const normalizedExternalReference =
      dto.externalReference !== undefined
        ? dto.externalReference?.trim()
          ? dto.externalReference.trim()
          : null
        : undefined;

    let updated = await this.prisma.reservation.update({
      where: { id },
      data: {
        ...rest,
        ...documentData,
        checkIn: dto.checkIn ? new Date(dto.checkIn) : undefined,
        checkOut: dto.checkOut ? new Date(dto.checkOut) : undefined,
        lateCheckOutAt,
        externalReference: normalizedExternalReference,
      },
    });

    // Diff against the exact same normalized values just written, not the raw dto, so a
    // no-op edit (e.g. re-submitting the same externalReference with different whitespace)
    // is never recorded as a change.
    const changes = diffReservationFields(existing, {
      ...rest,
      externalReference: normalizedExternalReference,
      lateCheckOutAt,
    });
    for (const change of changes) {
      await this.eventsService.record(
        id,
        'FIELD_CHANGED',
        `${reservationFieldLabel(change.field)}: "${change.oldValue}" → "${change.newValue}"`,
        change.field,
        change.oldValue,
        change.newValue,
        actor,
      );
    }

    if (documentData) {
      const previous = this.documentCrypto.maskStored(existing) ?? '(vacío)';
      const next = this.documentCrypto.maskStored(updated) ?? '(vacío)';
      await this.eventsService.record(
        id,
        'FIELD_CHANGED',
        `${reservationFieldLabel('document')}: "${previous}" → "${next}"`,
        'document',
        previous,
        next,
        actor,
      );
    }

    // No longer asking for a payment can be the last thing a guest was waiting on.
    const stoppedAsking =
      (existing.askForPayment && dto.askForPayment === false) || (existing.askForDeposit && dto.askForDeposit === false);
    if (stoppedAsking) {
      await this.confirmationService.maybeAutoConfirm(id);
      updated = await this.findOne(id);
    }

    // Fire-and-forget: see the comment in create() above.
    void this.googleCalendarPushService.pushReservation(updated);

    // Setting the status to Cancelada in the form is a cancellation like the Cancelar button:
    // same event and same email to the guest.
    if (existing.status !== 'CANCELLED' && updated.status === 'CANCELLED') {
      await this.eventsService.record(id, 'RESERVATION_CANCELLED');
      if (updated.guestEmail) {
        void this.sendCancellationEmail(updated);
      }
    }

    // Staff path: no fillBlanksOnly. Changing the document can move the reservation to a
    // different guest (see GuestsService.syncFromReservation).
    const document = this.storedDocument(updated);
    if (updated.guestEmail || updated.guestPhone || document) {
      void this.guestsService.syncFromReservation(updated.id, {
        email: updated.guestEmail,
        name: updated.guestName,
        phone: updated.guestPhone,
        guestId: updated.guestId,
        actor,
        document,
      });
    }

    return updated;
  }

  // The document columns an edit writes, or undefined when it leaves the document alone
  // (no documentNumber in the edit, or the same document re-submitted). Only an explicitly
  // emptied documentNumber clears it — a stray documentType/documentCountry alone (e.g. echoed
  // back from a detail response) never does.
  private documentUpdate(existing: Reservation, fields: DocumentFields): EncodedDocument | typeof NO_DOCUMENT | undefined {
    if (fields.documentNumber === undefined) {
      return undefined;
    }
    const document = this.normalizeStaffDocument(fields);
    if (!document) {
      return existing.documentHash ? NO_DOCUMENT : undefined;
    }
    if (this.documentCrypto.hash(document) === existing.documentHash) {
      return undefined;
    }
    return this.documentCrypto.encode(document);
  }

  async markPaymentReceived(id: string) {
    const reservation = await this.findOne(id);
    if (reservation.confirmationPaymentReceivedAt) {
      return reservation;
    }

    const updated = await this.prisma.reservation.update({
      where: { id },
      data: { confirmationPaymentReceivedAt: new Date() },
    });
    await this.eventsService.record(id, 'PAYMENT_RECEIVED');
    await this.confirmationService.maybeAutoConfirm(id);
    return updated;
  }

  async markDepositReceived(id: string) {
    const reservation = await this.findOne(id);
    if (reservation.depositReceivedAt) {
      return reservation;
    }

    const updated = await this.prisma.reservation.update({
      where: { id },
      data: { depositReceivedAt: new Date() },
    });
    await this.eventsService.record(id, 'DEPOSIT_RECEIVED');
    await this.confirmationService.maybeAutoConfirm(id);
    return updated;
  }

  async markDepositReturned(id: string) {
    const reservation = await this.findOne(id);
    if (reservation.depositReturnedAt) {
      return reservation;
    }

    const updated = await this.prisma.reservation.update({
      where: { id },
      data: { depositReturnedAt: new Date() },
    });
    await this.eventsService.record(id, 'DEPOSIT_RETURNED');
    return updated;
  }

  async cancel(id: string) {
    const reservation = await this.findOne(id);
    if (reservation.status === 'CANCELLED') {
      return reservation;
    }

    const updated = await this.prisma.reservation.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });
    await this.eventsService.record(id, 'RESERVATION_CANCELLED');

    // Re-pushes to the shared Google Calendar so the event's title/color reflect the
    // cancellation (pushReservation tags it "[Cancelada]" rather than removing it) — same as
    // any other status update, see update() above.
    void this.googleCalendarPushService.pushReservation(updated);

    if (updated.guestEmail) {
      void this.sendCancellationEmail(updated);
    }

    return updated;
  }

  // Public (not just used internally by cancel()) so resendCancellationEmail() below can
  // retry it on demand. Returns whether it was queued, matching sendInitialEmail()'s and
  // ReservationConfirmationService.sendFinalEmail()'s same contract.
  async sendCancellationEmail(reservation: Reservation): Promise<boolean> {
    try {
      await this.emailService.sendCancellationEmail(
        reservation.guestEmail as string,
        reservation.guestName,
        reservation.checkIn,
        reservation.checkOut,
        reservation.id,
        reservation.lateCheckOutAt,
      );
      await this.eventsService.record(reservation.id, 'CANCELLATION_EMAIL_QUEUED');
      return true;
    } catch (error) {
      await this.eventsService.record(reservation.id, 'CANCELLATION_EMAIL_FAILED', (error as Error).message);
      await this.emailService.sendAlert(
        'Falló el email de cancelación',
        `Se canceló la reserva ${reservation.id} para ${reservation.guestName} pero no se pudo preparar el email de cancelación: ${(error as Error).message}`,
      );
      return false;
    }
  }

  // Explicit staff-triggered retry — always attempts the send regardless of whether one was
  // already tried, same as resendInitialEmail()/resendFinalEmail(). Only allowed once the
  // reservation is actually CANCELLED, since the email says the stay was cancelled.
  async resendCancellationEmail(id: string): Promise<{ sent: boolean; reservation: Reservation }> {
    const reservation = await this.findOne(id);
    if (!reservation.guestEmail) {
      throw new BadRequestException('This reservation has no guest email to send to');
    }
    if (reservation.status !== 'CANCELLED') {
      throw new BadRequestException('This reservation is not cancelled');
    }

    const sent = await this.sendCancellationEmail(reservation);
    return { sent, reservation: await this.findOne(id) };
  }

  listEvents(id: string) {
    return this.eventsService.listForReservation(id);
  }

  // A reservation whose late check-out is on a later day than its checkOut still holds the house
  // the night before that day, so it overlaps a stay starting before the late check-out's day.
  checkOverlap(checkIn: string, checkOut: string, excludeId?: string) {
    const newCheckIn = new Date(checkIn);
    return this.prisma.reservation.findMany({
      where: {
        id: excludeId ? { not: excludeId } : undefined,
        status: { not: 'CANCELLED' },
        checkIn: { lt: new Date(checkOut) },
        OR: [
          { checkOut: { gt: newCheckIn } },
          { lateCheckOutAt: { gte: new Date(newCheckIn.getTime() + 24 * 60 * 60 * 1000) } },
        ],
      },
    });
  }
}
