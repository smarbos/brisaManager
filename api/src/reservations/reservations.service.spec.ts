import { DocumentCryptoService } from '../guest-documents/document-crypto.service';
import { Test } from '@nestjs/testing';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ReservationsService } from './reservations.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReservationEventsService } from '../reservation-events/reservation-events.service';
import { EmailService } from '../email/email.service';
import { ReservationConfirmationService } from '../reservation-confirmation/reservation-confirmation.service';
import { GoogleCalendarPushService } from '../google-calendar/google-calendar-push.service';
import { GuestsService } from '../guests/guests.service';
import { WhatsappOutboxService } from '../whatsapp/whatsapp-outbox.service';
import { WhatsappDeliveryService } from '../whatsapp/whatsapp-delivery.service';

describe('ReservationsService', () => {
  const originalEnv = process.env;
  afterEach(() => {
    process.env = originalEnv;
  });
  let service: ReservationsService;
  let prisma: {
    reservation: {
      create: jest.Mock;
      findMany: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
    };
    guest: { findUnique: jest.Mock };
  };
  let eventsService: { record: jest.Mock };
  let emailService: { sendInitialConfirmationEmail: jest.Mock; sendCancellationEmail: jest.Mock; sendAlert: jest.Mock };
  let confirmationService: { maybeAutoConfirm: jest.Mock };
  let googleCalendarPushService: { pushReservation: jest.Mock };
  let guestsService: { syncFromReservation: jest.Mock };
  let whatsappOutbox: { schedule: jest.Mock; hasPending: jest.Mock; pendingFor: jest.Mock };
  let whatsappDeliveryService: { recordSend: jest.Mock; latestByReservation: jest.Mock };

  beforeEach(async () => {
    process.env = { ...originalEnv, DOCUMENT_ENCRYPTION_KEY: '11'.repeat(32), DOCUMENT_HASH_KEY: '22'.repeat(32) };
    prisma = {
      reservation: {
        create: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      guest: { findUnique: jest.fn() },
    };
    eventsService = { record: jest.fn() };
    emailService = {
      sendInitialConfirmationEmail: jest.fn(),
      sendCancellationEmail: jest.fn(),
      sendAlert: jest.fn(),
    };
    confirmationService = { maybeAutoConfirm: jest.fn() };
    googleCalendarPushService = { pushReservation: jest.fn() };
    guestsService = { syncFromReservation: jest.fn() };
    whatsappOutbox = {
      schedule: jest.fn().mockResolvedValue({ id: 'wa-1' }),
      hasPending: jest.fn().mockResolvedValue(false),
      pendingFor: jest.fn().mockResolvedValue([]),
    };
    whatsappDeliveryService = {
      recordSend: jest.fn(),
      latestByReservation: jest.fn().mockResolvedValue(new Map()),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationsService,
        { provide: PrismaService, useValue: prisma },
        { provide: ReservationEventsService, useValue: eventsService },
        { provide: EmailService, useValue: emailService },
        { provide: ReservationConfirmationService, useValue: confirmationService },
        { provide: GoogleCalendarPushService, useValue: googleCalendarPushService },
        { provide: GuestsService, useValue: guestsService },
        { provide: WhatsappOutboxService, useValue: whatsappOutbox },
        { provide: WhatsappDeliveryService, useValue: whatsappDeliveryService },
        DocumentCryptoService,
      ],
    }).compile();

    service = moduleRef.get(ReservationsService);
  });

  const validDto = {
    guestName: 'Jane Doe',
    checkIn: '2026-01-10',
    checkOut: '2026-01-15',
    paxCount: 2,
    source: 'DIRECT' as const,
    totalAmount: 100000,
    currency: 'ARS',
  };

  it('rejects a reservation where checkOut is not after checkIn', async () => {
    await expect(
      service.create({ ...validDto, checkIn: '2026-01-15', checkOut: '2026-01-10' }),
    ).rejects.toThrow(BadRequestException);

    expect(prisma.reservation.create).not.toHaveBeenCalled();
  });

  it('creates a reservation with valid dates', async () => {
    prisma.reservation.create.mockResolvedValue({ id: '1', ...validDto });

    const result = await service.create(validDto);

    expect(result).toEqual({ id: '1', ...validDto });
    expect(prisma.reservation.create).toHaveBeenCalled();
  });

  it('records a RESERVATION_CREATED event on create', async () => {
    prisma.reservation.create.mockResolvedValue({ id: '1', ...validDto });

    await service.create(validDto);

    expect(eventsService.record).toHaveBeenCalledWith('1', 'RESERVATION_CREATED', 'Creada manualmente por el personal');
  });

  it('normalizes an empty-string externalReference to null on create', async () => {
    prisma.reservation.create.mockResolvedValue({ id: '1', ...validDto, externalReference: null });

    await service.create({ ...validDto, externalReference: '' });

    expect(prisma.reservation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ externalReference: null }),
    });
  });

  it('normalizes a whitespace-only externalReference to null on create', async () => {
    prisma.reservation.create.mockResolvedValue({ id: '1', ...validDto, externalReference: null });

    await service.create({ ...validDto, externalReference: '   ' });

    expect(prisma.reservation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ externalReference: null }),
    });
  });

  it('trims and keeps a real externalReference on create', async () => {
    prisma.reservation.create.mockResolvedValue({ id: '1', ...validDto, externalReference: 'uid-1' });

    await service.create({ ...validDto, externalReference: '  uid-1  ' });

    expect(prisma.reservation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ externalReference: 'uid-1' }),
    });
  });

  it('throws NotFoundException when updating a reservation that does not exist', async () => {
    prisma.reservation.findUnique.mockResolvedValue(null);

    await expect(service.update('missing-id', { guestName: 'New Name' })).rejects.toThrow(NotFoundException);
  });

  it('pushes the reservation to Google Calendar after creating it', async () => {
    const created = { id: '1', ...validDto };
    prisma.reservation.create.mockResolvedValue(created);

    await service.create(validDto);

    expect(googleCalendarPushService.pushReservation).toHaveBeenCalledWith(created);
  });

  it('pushes the reservation to Google Calendar after updating it', async () => {
    prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto });
    const updated = { id: '1', ...validDto, guestName: 'Updated Name' };
    prisma.reservation.update.mockResolvedValue(updated);

    await service.update('1', { guestName: 'Updated Name' });

    expect(googleCalendarPushService.pushReservation).toHaveBeenCalledWith(updated);
  });

  it('syncs the guest after creating a reservation with a guestEmail', async () => {
    const created = { id: '1', ...validDto, guestEmail: 'jane@example.com', guestPhone: '+54911' };
    prisma.reservation.create.mockResolvedValue(created);

    await service.create({ ...validDto, guestEmail: 'jane@example.com', guestPhone: '+54911' });

    expect(guestsService.syncFromReservation).toHaveBeenCalledWith('1', {
      email: 'jane@example.com',
      name: created.guestName,
      phone: '+54911',
      guestId: undefined,
      actor: undefined,
      document: null,
    });
  });

  it('does not sync a guest when guestEmail is absent on create', async () => {
    prisma.reservation.create.mockResolvedValue({ id: '1', ...validDto, guestEmail: null });

    await service.create(validDto);

    expect(guestsService.syncFromReservation).not.toHaveBeenCalled();
  });

  it('syncs the guest after updating a reservation with a guestEmail', async () => {
    prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto });
    const updated = { id: '1', ...validDto, guestEmail: 'jane@example.com', guestName: 'Updated Name', guestPhone: null };
    prisma.reservation.update.mockResolvedValue(updated);

    await service.update('1', { guestName: 'Updated Name' });

    expect(guestsService.syncFromReservation).toHaveBeenCalledWith('1', {
      email: 'jane@example.com',
      name: 'Updated Name',
      phone: null,
      guestId: undefined,
      actor: undefined,
      document: null,
    });
  });

  describe('identity document (staff)', () => {
    const DNI = { type: 'DNI', country: 'AR', number: '12345678' } as const;
    let crypto: DocumentCryptoService;

    beforeEach(() => {
      crypto = new DocumentCryptoService();
    });

    it('stores a document entered at creation encrypted, never spreading the raw number into Prisma', async () => {
      prisma.reservation.create.mockImplementation(({ data }) => Promise.resolve({ id: '1', ...data }));

      await service.create({ ...validDto, guestEmail: 'jane@example.com', documentType: 'DNI', documentNumber: '12.345.678' });

      const data = prisma.reservation.create.mock.calls[0][0].data;
      expect(data).not.toHaveProperty('documentNumber');
      expect(data).toMatchObject({ documentType: 'DNI', documentCountry: 'AR', documentHash: crypto.hash(DNI) });
      expect(data.documentNumberEncrypted).not.toContain('12345678');
      expect(guestsService.syncFromReservation).toHaveBeenCalledWith('1', expect.objectContaining({ document: DNI }));
      expect(guestsService.syncFromReservation.mock.calls[0][1]).not.toHaveProperty('fillBlanksOnly');
    });

    it('rejects an invalid staff document with the same Spanish 400 as check-in', async () => {
      await expect(service.create({ ...validDto, documentType: 'DNI', documentNumber: '12' })).rejects.toThrow(
        'El DNI debe tener 7 u 8 dígitos.',
      );
      expect(prisma.reservation.create).not.toHaveBeenCalled();
    });

    it('records a document change on edit with masked values only', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto, ...crypto.encode({ ...DNI, number: '87654321' }) });
      prisma.reservation.update.mockImplementation(({ data }) => Promise.resolve({ id: '1', ...validDto, ...data }));

      await service.update('1', { documentType: 'DNI', documentNumber: '12345678' }, 'staff@x');

      expect(eventsService.record).toHaveBeenCalledWith(
        '1',
        'FIELD_CHANGED',
        'Documento: "DNI ···321" → "DNI ···678"',
        'document',
        'DNI ···321',
        'DNI ···678',
        'staff@x',
      );
      expect(JSON.stringify(eventsService.record.mock.calls)).not.toMatch(/12345678|87654321/);
      expect(guestsService.syncFromReservation).toHaveBeenCalledWith('1', expect.objectContaining({ document: DNI }));
    });

    it('leaves the document untouched when the edit re-submits the same one', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto, ...crypto.encode(DNI) });
      prisma.reservation.update.mockImplementation(({ data }) => Promise.resolve({ id: '1', ...validDto, ...data }));

      await service.update('1', { documentType: 'DNI', documentNumber: '12.345.678' });

      expect(prisma.reservation.update.mock.calls[0][0].data).not.toHaveProperty('documentHash');
      expect(eventsService.record).not.toHaveBeenCalledWith('1', 'FIELD_CHANGED', expect.anything(), 'document', expect.anything(), expect.anything(), undefined);
    });

    it('clears the document when the edit empties the number', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto, ...crypto.encode(DNI) });
      prisma.reservation.update.mockImplementation(({ data }) => Promise.resolve({ id: '1', ...validDto, ...data }));

      await service.update('1', { documentNumber: null });

      expect(prisma.reservation.update.mock.calls[0][0].data).toMatchObject({
        documentType: null,
        documentCountry: null,
        documentNumberEncrypted: null,
        documentHash: null,
      });
    });

    it('never clears the document when an edit carries documentType but no documentNumber', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto, ...crypto.encode(DNI) });
      prisma.reservation.update.mockImplementation(({ data }) => Promise.resolve({ id: '1', ...validDto, ...data }));

      await service.update('1', { guestName: 'Jane', documentType: 'DNI', documentCountry: 'AR' });

      const data = prisma.reservation.update.mock.calls[0][0].data;
      expect(data).not.toHaveProperty('documentHash');
      expect(data).not.toHaveProperty('documentNumberEncrypted');
    });

    it('returns the guest\'s marketing consent on the detail view', async () => {
      const consentAt = new Date('2026-09-01');
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto, guestId: 'g1' });
      prisma.guest.findUnique.mockResolvedValue({ marketingConsentAt: consentAt });
      whatsappDeliveryService.latestByReservation.mockResolvedValue(new Map());

      const result = await service.findOneWithWhatsappStatus('1');

      expect(result.guestMarketingConsentAt).toBe(consentAt);
    });

    it('returns the decrypted document on the detail view, without ciphertext or hash', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto, ...crypto.encode(DNI) });
      whatsappDeliveryService.latestByReservation.mockResolvedValue(new Map());

      const result = await service.findOneWithWhatsappStatus('1');

      expect(result.document).toEqual(DNI);
      expect(result).not.toHaveProperty('documentHash');
      expect(result).not.toHaveProperty('documentNumberEncrypted');
    });
  });

  describe('field change tracking on update', () => {
    it('records a FIELD_CHANGED event with the field, old value, and new value', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto });
      prisma.reservation.update.mockResolvedValue({ id: '1', ...validDto, guestName: 'Updated Name' });

      await service.update('1', { guestName: 'Updated Name' });

      expect(eventsService.record).toHaveBeenCalledWith(
        '1',
        'FIELD_CHANGED',
        'Nombre del huésped: "Jane Doe" → "Updated Name"',
        'guestName',
        'Jane Doe',
        'Updated Name',
        undefined,
      );
    });

    it('passes the given actor through to the recorded event', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto });
      prisma.reservation.update.mockResolvedValue({ id: '1', ...validDto, guestName: 'Updated Name' });

      await service.update('1', { guestName: 'Updated Name' }, 'staff@labrisa.com.ar');

      expect(eventsService.record).toHaveBeenCalledWith(
        '1',
        'FIELD_CHANGED',
        'Nombre del huésped: "Jane Doe" → "Updated Name"',
        'guestName',
        'Jane Doe',
        'Updated Name',
        'staff@labrisa.com.ar',
      );
    });

    it('records one FIELD_CHANGED event per changed field', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto });
      prisma.reservation.update.mockResolvedValue({ id: '1', ...validDto, totalAmount: 150000, paxCount: 4 });

      await service.update('1', { totalAmount: 150000, paxCount: 4 });

      expect(eventsService.record).toHaveBeenCalledWith('1', 'FIELD_CHANGED', expect.stringContaining('Cantidad de pasajeros'), 'paxCount', '2', '4', undefined);
      expect(eventsService.record).toHaveBeenCalledWith('1', 'FIELD_CHANGED', expect.stringContaining('Monto total'), 'totalAmount', '100000', '150000', undefined);
    });

    it('records a changed check-in date against its stored ISO date', async () => {
      prisma.reservation.findUnique.mockResolvedValue({
        id: '1',
        ...validDto,
        checkIn: new Date('2026-01-10T00:00:00.000Z'),
        checkOut: new Date('2026-01-15T00:00:00.000Z'),
      });
      prisma.reservation.update.mockResolvedValue({ id: '1', ...validDto, checkIn: '2026-01-12' });

      await service.update('1', { checkIn: '2026-01-12' });

      expect(eventsService.record).toHaveBeenCalledWith(
        '1',
        'FIELD_CHANGED',
        'Check-in: "2026-01-10" → "2026-01-12"',
        'checkIn',
        '2026-01-10',
        '2026-01-12',
        undefined,
      );
    });

    it('does not record a FIELD_CHANGED event when nothing actually changed', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto });
      prisma.reservation.update.mockResolvedValue({ id: '1', ...validDto });

      await service.update('1', { guestName: validDto.guestName });

      expect(eventsService.record).not.toHaveBeenCalled();
    });

    it('does not record a FIELD_CHANGED event for a field the update omits entirely', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto });
      prisma.reservation.update.mockResolvedValue({ id: '1', ...validDto, notes: 'unrelated update' });

      await service.update('1', { notes: undefined });

      expect(eventsService.record).not.toHaveBeenCalled();
    });
  });

  describe('externalReference normalization on update', () => {
    beforeEach(() => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto });
      prisma.reservation.update.mockResolvedValue({ id: '1', ...validDto, externalReference: null });
    });

    it('normalizes an empty-string externalReference to null on update', async () => {
      await service.update('1', { externalReference: '' });

      expect(prisma.reservation.update).toHaveBeenCalledWith({
        where: { id: '1' },
        data: expect.objectContaining({ externalReference: null }),
      });
    });

    it('normalizes a whitespace-only externalReference to null on update', async () => {
      await service.update('1', { externalReference: '   ' });

      expect(prisma.reservation.update).toHaveBeenCalledWith({
        where: { id: '1' },
        data: expect.objectContaining({ externalReference: null }),
      });
    });

    it('leaves externalReference untouched (undefined) on update when omitted from the dto', async () => {
      await service.update('1', { guestName: 'New Name' });

      expect(prisma.reservation.update).toHaveBeenCalledWith({
        where: { id: '1' },
        data: expect.objectContaining({ externalReference: undefined }),
      });
    });

    it('trims and keeps a real externalReference on update', async () => {
      await service.update('1', { externalReference: '  uid-2  ' });

      expect(prisma.reservation.update).toHaveBeenCalledWith({
        where: { id: '1' },
        data: expect.objectContaining({ externalReference: 'uid-2' }),
      });
    });
  });

  describe('onboarding actions', () => {
    it('sends the initial email when a reservation is created with a guestEmail', async () => {
      prisma.reservation.create.mockResolvedValue({
        id: '1',
        guestName: 'Jane Doe',
        guestEmail: 'jane@example.com',
        confirmationToken: 'tok-1',
        ...validDto,
      });
      emailService.sendInitialConfirmationEmail.mockResolvedValue(undefined);

      await service.create({ ...validDto, guestEmail: 'jane@example.com' });

      expect(emailService.sendInitialConfirmationEmail).toHaveBeenCalledWith(
        'jane@example.com',
        'Jane Doe',
        expect.stringContaining('tok-1'),
        '1',
      );
      // Queued, not sent: "sent" (confirmationEmailSentAt, INITIAL_EMAIL_SENT) is recorded by
      // EmailSenderService once the 5-minute wait is over and it actually goes out.
      expect(eventsService.record).toHaveBeenCalledWith('1', 'INITIAL_EMAIL_QUEUED');
      expect(prisma.reservation.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ confirmationEmailSentAt: expect.anything() }) }),
      );
    });

    it('does not attempt to send an email when guestEmail is absent', async () => {
      prisma.reservation.create.mockResolvedValue({ id: '1', guestName: 'Jane Doe', guestEmail: null, ...validDto });

      await service.create(validDto);

      expect(emailService.sendInitialConfirmationEmail).not.toHaveBeenCalled();
    });

    it('marks the 30% payment as received and checks auto-confirmation', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', confirmationPaymentReceivedAt: null });
      prisma.reservation.update.mockResolvedValue({ id: '1', confirmationPaymentReceivedAt: new Date() });

      await service.markPaymentReceived('1');

      expect(prisma.reservation.update).toHaveBeenCalledWith({
        where: { id: '1' },
        data: { confirmationPaymentReceivedAt: expect.any(Date) },
      });
      expect(eventsService.record).toHaveBeenCalledWith('1', 'PAYMENT_RECEIVED');
      expect(confirmationService.maybeAutoConfirm).toHaveBeenCalledWith('1');
    });

    it('marking payment received is idempotent', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', confirmationPaymentReceivedAt: new Date() });

      await service.markPaymentReceived('1');

      expect(prisma.reservation.update).not.toHaveBeenCalled();
    });
  });

  describe('cancel', () => {
    it('marks the reservation as cancelled, records an event, and pushes the removal to the calendar', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', status: 'PENDING' });
      const cancelled = { id: '1', status: 'CANCELLED' };
      prisma.reservation.update.mockResolvedValue(cancelled);

      const result = await service.cancel('1');

      expect(prisma.reservation.update).toHaveBeenCalledWith({
        where: { id: '1' },
        data: { status: 'CANCELLED' },
      });
      expect(eventsService.record).toHaveBeenCalledWith('1', 'RESERVATION_CANCELLED');
      expect(googleCalendarPushService.pushReservation).toHaveBeenCalledWith(cancelled);
      expect(result).toBe(cancelled);
    });

    it('is a no-op when the reservation is already cancelled', async () => {
      const existing = { id: '1', status: 'CANCELLED' };
      prisma.reservation.findUnique.mockResolvedValue(existing);

      const result = await service.cancel('1');

      expect(prisma.reservation.update).not.toHaveBeenCalled();
      expect(eventsService.record).not.toHaveBeenCalled();
      expect(googleCalendarPushService.pushReservation).not.toHaveBeenCalled();
      expect(result).toBe(existing);
    });

    it('sends a cancellation email when the reservation has a guest email', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', status: 'PENDING' });
      const checkIn = new Date('2026-11-06');
      const checkOut = new Date('2026-11-08');
      const cancelled = { id: '1', status: 'CANCELLED', guestName: 'Jane Doe', guestEmail: 'jane@example.com', checkIn, checkOut };
      prisma.reservation.update.mockResolvedValue(cancelled);
      emailService.sendCancellationEmail.mockResolvedValue(undefined);

      await service.cancel('1');
      // sendCancellationEmail is fire-and-forget from cancel()'s perspective, and itself
      // awaits before recording the event — flush the microtask queue so that inner
      // continuation has actually run before asserting on it.
      await Promise.resolve();
      await Promise.resolve();

      expect(emailService.sendCancellationEmail).toHaveBeenCalledWith(
        'jane@example.com',
        'Jane Doe',
        checkIn,
        checkOut,
        '1',
        undefined,
      );
      expect(eventsService.record).toHaveBeenCalledWith('1', 'CANCELLATION_EMAIL_QUEUED');
    });

    it('does not attempt a cancellation email when the reservation has no guest email', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', status: 'PENDING' });
      const cancelled = { id: '1', status: 'CANCELLED', guestName: 'Jane Doe', guestEmail: null };
      prisma.reservation.update.mockResolvedValue(cancelled);

      await service.cancel('1');

      expect(emailService.sendCancellationEmail).not.toHaveBeenCalled();
    });

    it('records a failure event and sends an alert when the cancellation email fails', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', status: 'PENDING' });
      const cancelled = {
        id: '1',
        status: 'CANCELLED',
        guestName: 'Jane Doe',
        guestEmail: 'jane@example.com',
        checkIn: new Date('2026-11-06'),
        checkOut: new Date('2026-11-08'),
      };
      prisma.reservation.update.mockResolvedValue(cancelled);
      emailService.sendCancellationEmail.mockRejectedValue(new Error('bounced'));

      await service.cancel('1');
      // The failure handling is inside a fire-and-forget call — flush the microtask queue.
      await Promise.resolve();
      await Promise.resolve();

      expect(eventsService.record).toHaveBeenCalledWith('1', 'CANCELLATION_EMAIL_FAILED', 'bounced');
      expect(emailService.sendAlert).toHaveBeenCalledWith(
        'Falló el email de cancelación',
        expect.stringContaining('bounced'),
      );
    });
  });

  describe('resendInitialEmail', () => {
    it('resends the email and reports success', async () => {
      prisma.reservation.findUnique.mockResolvedValue({
        id: '1',
        guestName: 'Jane Doe',
        guestEmail: 'jane@example.com',
        confirmationToken: 'tok-1',
      });
      emailService.sendInitialConfirmationEmail.mockResolvedValue(undefined);

      const result = await service.resendInitialEmail('1');

      expect(emailService.sendInitialConfirmationEmail).toHaveBeenCalledWith(
        'jane@example.com',
        'Jane Doe',
        expect.stringContaining('tok-1'),
        '1',
      );
      // Queued, not sent: "sent" (confirmationEmailSentAt, INITIAL_EMAIL_SENT) is recorded by
      // EmailSenderService once the 5-minute wait is over and it actually goes out.
      expect(eventsService.record).toHaveBeenCalledWith('1', 'INITIAL_EMAIL_QUEUED');
      expect(prisma.reservation.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ confirmationEmailSentAt: expect.anything() }) }),
      );
      expect(result.sent).toBe(true);
    });

    it('reports failure without throwing when the email provider rejects the send', async () => {
      prisma.reservation.findUnique.mockResolvedValue({
        id: '1',
        guestName: 'Jane Doe',
        guestEmail: 'jane@example.com',
        confirmationToken: 'tok-1',
      });
      emailService.sendInitialConfirmationEmail.mockRejectedValue(new Error('domain not verified'));

      const result = await service.resendInitialEmail('1');

      expect(eventsService.record).toHaveBeenCalledWith('1', 'INITIAL_EMAIL_FAILED', 'domain not verified');
      expect(result.sent).toBe(false);
    });

    it('refuses to resend when the reservation has no guest email', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', guestName: 'Jane Doe', guestEmail: null });

      await expect(service.resendInitialEmail('1')).rejects.toBeInstanceOf(BadRequestException);
      expect(emailService.sendInitialConfirmationEmail).not.toHaveBeenCalled();
    });
  });

  describe('cancelling from the edit form', () => {
    const checkIn = new Date('2026-11-06');
    const checkOut = new Date('2026-11-08');
    const existing = { id: '1', ...validDto, status: 'CONFIRMED', guestName: 'Jane Doe', guestEmail: 'jane@example.com', checkIn, checkOut };

    async function flush() {
      for (let i = 0; i < 4; i++) await Promise.resolve();
    }

    it('records the cancellation and sends the same email as the Cancelar button', async () => {
      prisma.reservation.findUnique.mockResolvedValue(existing);
      prisma.reservation.update.mockResolvedValue({ ...existing, status: 'CANCELLED' });
      emailService.sendCancellationEmail.mockResolvedValue(undefined);

      await service.update('1', { status: 'CANCELLED' } as never, 'staff@x');
      await flush();

      expect(eventsService.record).toHaveBeenCalledWith('1', 'RESERVATION_CANCELLED');
      expect(emailService.sendCancellationEmail).toHaveBeenCalledWith(
        'jane@example.com',
        'Jane Doe',
        checkIn,
        checkOut,
        '1',
        undefined,
      );
      expect(eventsService.record).toHaveBeenCalledWith('1', 'CANCELLATION_EMAIL_QUEUED');
    });

    it('sends nothing when the reservation was already cancelled', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ ...existing, status: 'CANCELLED' });
      prisma.reservation.update.mockResolvedValue({ ...existing, status: 'CANCELLED', notes: 'x' });

      await service.update('1', { status: 'CANCELLED', notes: 'x' } as never);
      await flush();

      expect(eventsService.record).not.toHaveBeenCalledWith('1', 'RESERVATION_CANCELLED');
      expect(emailService.sendCancellationEmail).not.toHaveBeenCalled();
    });

    it('records the cancellation but sends no email when there is no guest email', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ ...existing, guestEmail: null });
      prisma.reservation.update.mockResolvedValue({ ...existing, guestEmail: null, status: 'CANCELLED' });

      await service.update('1', { status: 'CANCELLED' } as never);
      await flush();

      expect(eventsService.record).toHaveBeenCalledWith('1', 'RESERVATION_CANCELLED');
      expect(emailService.sendCancellationEmail).not.toHaveBeenCalled();
    });

    it('sends nothing for other status changes', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ ...existing, status: 'PENDING' });
      prisma.reservation.update.mockResolvedValue({ ...existing, status: 'CONFIRMED' });

      await service.update('1', { status: 'CONFIRMED' } as never);
      await flush();

      expect(emailService.sendCancellationEmail).not.toHaveBeenCalled();
    });
  });

  describe('resendCancellationEmail', () => {
    const checkIn = new Date('2026-11-06');
    const checkOut = new Date('2026-11-08');

    it('resends the email and reports success', async () => {
      prisma.reservation.findUnique.mockResolvedValue({
        id: '1',
        status: 'CANCELLED',
        guestName: 'Jane Doe',
        guestEmail: 'jane@example.com',
        checkIn,
        checkOut,
      });
      emailService.sendCancellationEmail.mockResolvedValue(undefined);

      const result = await service.resendCancellationEmail('1');

      expect(emailService.sendCancellationEmail).toHaveBeenCalledWith(
        'jane@example.com',
        'Jane Doe',
        checkIn,
        checkOut,
        '1',
        undefined,
      );
      expect(eventsService.record).toHaveBeenCalledWith('1', 'CANCELLATION_EMAIL_QUEUED');
      expect(result.sent).toBe(true);
    });

    it('reports failure without throwing when the email provider rejects the send', async () => {
      prisma.reservation.findUnique.mockResolvedValue({
        id: '1',
        status: 'CANCELLED',
        guestName: 'Jane Doe',
        guestEmail: 'jane@example.com',
        checkIn,
        checkOut,
      });
      emailService.sendCancellationEmail.mockRejectedValue(new Error('bounced'));

      const result = await service.resendCancellationEmail('1');

      expect(eventsService.record).toHaveBeenCalledWith('1', 'CANCELLATION_EMAIL_FAILED', 'bounced');
      expect(result.sent).toBe(false);
    });

    it('refuses to resend when the reservation has no guest email', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', status: 'CANCELLED', guestEmail: null });

      await expect(service.resendCancellationEmail('1')).rejects.toBeInstanceOf(BadRequestException);
      expect(emailService.sendCancellationEmail).not.toHaveBeenCalled();
    });

    it('refuses to resend when the reservation is not cancelled', async () => {
      prisma.reservation.findUnique.mockResolvedValue({
        id: '1',
        status: 'PENDING',
        guestEmail: 'jane@example.com',
      });

      await expect(service.resendCancellationEmail('1')).rejects.toBeInstanceOf(BadRequestException);
      expect(emailService.sendCancellationEmail).not.toHaveBeenCalled();
    });
  });

  describe('checkOverlap', () => {
    it('queries for non-cancelled reservations overlapping the given range', async () => {
      prisma.reservation.findMany.mockResolvedValue([{ id: 'res-1' }]);

      const result = await service.checkOverlap('2026-05-02', '2026-05-04');

      expect(prisma.reservation.findMany).toHaveBeenCalledWith({
        where: {
          id: undefined,
          status: { not: 'CANCELLED' },
          checkIn: { lt: new Date('2026-05-04') },
          // A late check-out on a later day holds the night before it too.
          OR: [
            { checkOut: { gt: new Date('2026-05-02') } },
            { lateCheckOutAt: { gte: new Date('2026-05-03') } },
          ],
        },
      });
      expect(result).toEqual([{ id: 'res-1' }]);
    });

    it('excludes the given id when editing an existing reservation', async () => {
      prisma.reservation.findMany.mockResolvedValue([]);

      await service.checkOverlap('2026-05-02', '2026-05-04', 'res-1');

      expect(prisma.reservation.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: { not: 'res-1' } }),
      });
    });
  });
  describe('sendInitialWhatsapp', () => {
    const reservation = {
      id: 'res-1',
      guestName: 'Jane Doe',
      guestPhone: '+5491122334455',
      checkIn: new Date('2026-12-12T00:00:00Z'),
      checkOut: new Date('2026-12-15T00:00:00Z'),
      confirmationToken: 'tok-1',
    } as never;

    it('queues the check-in link template, leaving the "sent" stamp and event to the actual send', async () => {
      const result = await service.sendInitialWhatsapp(reservation);

      expect(result).toBe(true);
      expect(whatsappOutbox.schedule).toHaveBeenCalledWith({
        reservationId: 'res-1',
        kind: 'CHECKIN_LINK',
        phone: '+5491122334455',
        message: expect.objectContaining({
          variables: { '1': 'Jane Doe', '2': '12/12/2026', '3': '15/12/2026', '4': 'tok-1' },
        }),
      });
      expect(prisma.reservation.update).not.toHaveBeenCalled();
      expect(eventsService.record).not.toHaveBeenCalledWith('res-1', 'INITIAL_WHATSAPP_SENT');
    });

    it('records a failure when the message cannot be queued', async () => {
      whatsappOutbox.schedule.mockResolvedValue(null);

      const result = await service.sendInitialWhatsapp(reservation);

      expect(result).toBe(false);
      expect(prisma.reservation.update).not.toHaveBeenCalled();
      expect(eventsService.record).toHaveBeenCalledWith('res-1', 'INITIAL_WHATSAPP_FAILED', expect.any(String));
    });

    it('records an invalid phone as the failure reason and never calls Twilio', async () => {
      const result = await service.sendInitialWhatsapp({ ...(reservation as object), guestPhone: '12345' } as never);

      expect(result).toBe(false);
      expect(whatsappOutbox.schedule).not.toHaveBeenCalled();
      expect(eventsService.record).toHaveBeenCalledWith(
        'res-1',
        'INITIAL_WHATSAPP_FAILED',
        expect.stringContaining('12345'),
      );
      // Tracked as a rejected send too, so the admin list flags it like any other failure.
      expect(whatsappDeliveryService.recordSend).toHaveBeenCalledWith(
        { reservationId: 'res-1', kind: 'CHECKIN_LINK' },
        expect.objectContaining({ accepted: false }),
      );
    });

    it('resolves to false instead of rejecting when queuing throws', async () => {
      whatsappOutbox.schedule.mockRejectedValue(new Error('db down'));

      await expect(service.sendInitialWhatsapp(reservation)).resolves.toBe(false);
    });
  });

  describe('WhatsApp on create', () => {
    it('sends the check-in link when the new reservation has a phone', async () => {
      const created = {
        id: '1',
        ...validDto,
        guestPhone: '+5491122334455',
        confirmationToken: 'tok-1',
        checkIn: new Date('2026-01-10'),
        checkOut: new Date('2026-01-15'),
      };
      prisma.reservation.create.mockResolvedValue(created);

      await service.create({ ...validDto, guestPhone: '+5491122334455' });

      expect(whatsappOutbox.schedule).toHaveBeenCalledWith(
        expect.objectContaining({ reservationId: '1', kind: 'CHECKIN_LINK', phone: '+5491122334455' }),
      );
    });

    it('does not send when the new reservation has no phone', async () => {
      prisma.reservation.create.mockResolvedValue({ id: '1', ...validDto });

      await service.create(validDto);

      expect(whatsappOutbox.schedule).not.toHaveBeenCalled();
    });
  });

  describe('notifyGuest on create', () => {
    const contactDto = { ...validDto, guestEmail: 'jane@example.com', guestPhone: '+5491122334455' };

    it('with notifyGuest false, saves the reservation without messaging the guest', async () => {
      const created = { id: '1', ...contactDto };
      prisma.reservation.create.mockResolvedValue(created);

      await service.create({ ...contactDto, notifyGuest: false });

      expect(emailService.sendInitialConfirmationEmail).not.toHaveBeenCalled();
      expect(whatsappOutbox.schedule).not.toHaveBeenCalled();
      expect(prisma.reservation.create.mock.calls[0][0].data).not.toHaveProperty('notifyGuest');
      expect(eventsService.record).toHaveBeenCalledWith(
        '1',
        'RESERVATION_CREATED',
        'Creada manualmente por el personal, sin notificar al huésped',
      );
      expect(googleCalendarPushService.pushReservation).toHaveBeenCalledWith(created);
      expect(guestsService.syncFromReservation).toHaveBeenCalled();
    });

    it('with notifyGuest true, messages the guest and does not store the flag', async () => {
      prisma.reservation.create.mockResolvedValue({
        id: '1',
        ...contactDto,
        checkIn: new Date(contactDto.checkIn),
        checkOut: new Date(contactDto.checkOut),
      });

      await service.create({ ...contactDto, notifyGuest: true });

      expect(emailService.sendInitialConfirmationEmail).toHaveBeenCalled();
      expect(whatsappOutbox.schedule).toHaveBeenCalled();
      expect(prisma.reservation.create.mock.calls[0][0].data).not.toHaveProperty('notifyGuest');
    });
  });

  describe('sendInitialWhatsappById', () => {
    it('rejects a reservation with no phone', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', guestPhone: null });

      await expect(service.sendInitialWhatsappById('1')).rejects.toBeInstanceOf(BadRequestException);
      expect(whatsappOutbox.schedule).not.toHaveBeenCalled();
    });

    it('sends even if one was already sent, and returns the refreshed reservation', async () => {
      const existing = {
        id: '1',
        guestName: 'Jane Doe',
        guestPhone: '+5491122334455',
        checkIn: new Date('2026-12-12T00:00:00Z'),
        checkOut: new Date('2026-12-15T00:00:00Z'),
        confirmationToken: 'tok-1',
        confirmationWhatsappSentAt: new Date('2026-09-01'),
      };
      prisma.reservation.findUnique.mockResolvedValue(existing);

      const result = await service.sendInitialWhatsappById('1');

      expect(whatsappOutbox.schedule).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ sent: true, reservation: existing });
    });

    it('refuses while a check-in link is still waiting in the outbox', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', guestPhone: '+5491122334455' });
      whatsappOutbox.hasPending.mockResolvedValue(true);

      await expect(service.sendInitialWhatsappById('1')).rejects.toBeInstanceOf(ConflictException);
      expect(whatsappOutbox.hasPending).toHaveBeenCalledWith('1', 'CHECKIN_LINK');
      expect(whatsappOutbox.schedule).not.toHaveBeenCalled();
    });
  });
  describe('findAll WhatsApp issues', () => {
    it('attaches whatsappIssues computed from each reservation\'s latest sends', async () => {
      const base = {
        checkIn: new Date('2099-01-10'),
        datesConfirmedAt: null,
        confirmationPaymentReceivedAt: null,
      };
      prisma.reservation.findMany.mockResolvedValue([
        { ...base, id: 'res-1' },
        { ...base, id: 'res-2' },
      ]);
      whatsappDeliveryService.latestByReservation.mockResolvedValue(
        new Map([
          ['res-1', [{ kind: 'CHECKIN_LINK', status: 'undelivered', errorCode: '63016', createdAt: new Date() }]],
          ['res-2', [{ kind: 'CHECKIN_LINK', status: 'delivered', errorCode: null, createdAt: new Date() }]],
        ]),
      );

      const result = await service.findAll({});

      expect(whatsappDeliveryService.latestByReservation).toHaveBeenCalledWith(['res-1', 'res-2']);
      expect(result[0].whatsappIssues).toEqual([{ kind: 'CHECKIN_LINK', status: 'undelivered', errorCode: '63016' }]);
      expect(result[1].whatsappIssues).toEqual([]);
    });
  });

  describe('guest contact on update', () => {
    it('rejects an edit that leaves the reservation with neither email nor phone', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', guestEmail: 'jane@example.com', guestPhone: null });

      await expect(service.update('1', { guestEmail: null, guestPhone: null })).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.reservation.update).not.toHaveBeenCalled();
    });

    it('allows an edit that does not touch the contact fields, even on a reservation that has none', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', guestEmail: null, guestPhone: null, checkIn: new Date('2026-01-10'), checkOut: new Date('2026-01-15') });
      prisma.reservation.update.mockResolvedValue({ id: '1', guestEmail: null, guestPhone: null });

      await expect(service.update('1', { paxCount: 3 })).resolves.toBeDefined();
    });
  });

  describe('payment requests', () => {
    it.each([
      ['BOOKING' as const, true],
      ['DIRECT' as const, true],
      ['AIRBNB' as const, false],
      ['OTHER' as const, true],
    ])('a new %s reservation asks for both payments by default: %s', async (source, asked) => {
      prisma.reservation.create.mockResolvedValue({ id: '1', ...validDto, source });

      await service.create({ ...validDto, source });

      expect(prisma.reservation.create.mock.calls[0][0].data).toMatchObject({ askForPayment: asked, askForDeposit: asked });
    });

    it('uses the staff choice over the channel default', async () => {
      prisma.reservation.create.mockResolvedValue({ id: '1', ...validDto });

      await service.create({ ...validDto, askForPayment: true, askForDeposit: false });

      expect(prisma.reservation.create.mock.calls[0][0].data).toMatchObject({ askForPayment: true, askForDeposit: false });
    });

    it('records a change of what is asked for', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto, askForPayment: false, askForDeposit: false });
      prisma.reservation.update.mockResolvedValue({ id: '1', ...validDto, askForPayment: true, askForDeposit: false });

      await service.update('1', { askForPayment: true, askForDeposit: false }, 'staff@labrisa.com.ar');

      const changes = eventsService.record.mock.calls.filter(([, type]) => type === 'FIELD_CHANGED');
      expect(changes).toEqual([
        ['1', 'FIELD_CHANGED', 'Pedir pago: "No" → "Sí"', 'askForPayment', 'No', 'Sí', 'staff@labrisa.com.ar'],
      ]);
      expect(confirmationService.maybeAutoConfirm).not.toHaveBeenCalled();
    });

    it.each(['askForPayment', 'askForDeposit'])('checks for auto-confirmation when %s is turned off', async (field) => {
      prisma.reservation.findUnique.mockResolvedValue({ id: '1', ...validDto, askForPayment: true, askForDeposit: true });
      prisma.reservation.update.mockResolvedValue({ id: '1', ...validDto, askForPayment: true, askForDeposit: true });

      await service.update('1', { [field]: false });

      expect(confirmationService.maybeAutoConfirm).toHaveBeenCalledWith('1');
    });

    it('returns and pushes the confirmed reservation when turning a payment off confirms it', async () => {
      const before = { id: '1', ...validDto, status: 'PENDING', askForPayment: true, askForDeposit: false };
      const confirmed = { ...before, status: 'CONFIRMED', askForPayment: false };
      prisma.reservation.findUnique.mockResolvedValueOnce(before).mockResolvedValue(confirmed);
      prisma.reservation.update.mockResolvedValue({ ...before, askForPayment: false });

      const result = await service.update('1', { askForPayment: false });

      expect(result).toEqual(confirmed);
      expect(googleCalendarPushService.pushReservation).toHaveBeenCalledWith(confirmed);
    });
  });

  describe('sendPaymentRequest', () => {
    const reservation = {
      id: 'res-1',
      guestName: 'María',
      guestPhone: '+5491122334455',
      checkIn: new Date('2099-01-10'),
      checkOut: new Date('2099-01-15'),
      confirmationToken: 'tok-1',
      status: 'PENDING',
      askForPayment: true,
      askForDeposit: false,
      confirmationPaymentReceivedAt: null,
    };

    it('queues the payment template as a staff request', async () => {
      prisma.reservation.findUnique.mockResolvedValue(reservation);

      const result = await service.sendPaymentRequest('res-1');

      expect(result.sent).toBe(true);
      expect(whatsappOutbox.schedule).toHaveBeenCalledWith({
        reservationId: 'res-1',
        kind: 'DEPOSIT_REMINDER',
        phone: '+5491122334455',
        message: expect.objectContaining({ variables: { '1': 'María', '2': '10/01/2099', '3': 'tok-1' } }),
        staffRequested: true,
      });
      // Stamped (and PAYMENT_REQUEST_SENT recorded) only once it actually goes out.
      expect(prisma.reservation.update).not.toHaveBeenCalled();
    });

    it('refuses while a payment request is still waiting in the outbox', async () => {
      prisma.reservation.findUnique.mockResolvedValue(reservation);
      whatsappOutbox.hasPending.mockResolvedValue(true);

      await expect(service.sendPaymentRequest('res-1')).rejects.toBeInstanceOf(ConflictException);
      expect(whatsappOutbox.schedule).not.toHaveBeenCalled();
    });

    it('records a failure when it cannot be queued', async () => {
      prisma.reservation.findUnique.mockResolvedValue(reservation);
      whatsappOutbox.schedule.mockResolvedValue(null);

      const result = await service.sendPaymentRequest('res-1');

      expect(result.sent).toBe(false);
      expect(prisma.reservation.update).not.toHaveBeenCalled();
      expect(eventsService.record).toHaveBeenCalledWith('res-1', 'PAYMENT_REQUEST_FAILED', expect.any(String));
    });

    it.each([
      ['has no phone', { guestPhone: null }],
      ['does not ask for the payment', { askForPayment: false }],
      ['is already paid', { confirmationPaymentReceivedAt: new Date() }],
      ['is cancelled', { status: 'CANCELLED' }],
      ['is completed', { status: 'COMPLETED' }],
    ])('refuses when the reservation %s', async (_, overrides) => {
      prisma.reservation.findUnique.mockResolvedValue({ ...reservation, ...overrides });

      await expect(service.sendPaymentRequest('res-1')).rejects.toThrow(BadRequestException);
      expect(whatsappOutbox.schedule).not.toHaveBeenCalled();
    });
  });

  describe('late check-out', () => {
    const stored = {
      id: '1',
      ...validDto,
      checkIn: new Date('2026-01-10T00:00:00.000Z'),
      checkOut: new Date('2026-01-15T00:00:00.000Z'),
      lateCheckOutAt: null as Date | null,
    };

    it('stores the wall-clock time with UTC components on create', async () => {
      prisma.reservation.create.mockResolvedValue({ id: '1', ...validDto });

      await service.create({ ...validDto, lateCheckOutAt: '2026-01-15T15:30' });

      expect(prisma.reservation.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ lateCheckOutAt: new Date('2026-01-15T15:30:00.000Z') }),
      });
    });

    it('stores null when created without one', async () => {
      prisma.reservation.create.mockResolvedValue({ id: '1', ...validDto });

      await service.create(validDto);

      expect(prisma.reservation.create).toHaveBeenCalledWith({ data: expect.objectContaining({ lateCheckOutAt: null }) });
    });

    it('accepts a late check-out on a later day than checkOut', async () => {
      prisma.reservation.create.mockResolvedValue({ id: '1', ...validDto });

      await service.create({ ...validDto, lateCheckOutAt: '2026-01-16T11:00' });

      expect(prisma.reservation.create).toHaveBeenCalled();
    });

    it('rejects a late check-out on a day before checkOut', async () => {
      await expect(service.create({ ...validDto, lateCheckOutAt: '2026-01-14T15:00' })).rejects.toThrow(
        'El late check-out no puede ser antes del día de check-out.',
      );
      expect(prisma.reservation.create).not.toHaveBeenCalled();
    });

    it('rejects a date that does not exist', async () => {
      await expect(service.create({ ...validDto, checkOut: '2026-02-27', lateCheckOutAt: '2026-02-30T15:00' })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('sets one on edit and records the change', async () => {
      prisma.reservation.findUnique.mockResolvedValue(stored);
      prisma.reservation.update.mockResolvedValue(stored);

      await service.update('1', { lateCheckOutAt: '2026-01-15T14:00' });

      expect(prisma.reservation.update).toHaveBeenCalledWith({
        where: { id: '1' },
        data: expect.objectContaining({ lateCheckOutAt: new Date('2026-01-15T14:00:00.000Z') }),
      });
      expect(eventsService.record).toHaveBeenCalledWith(
        '1',
        'FIELD_CHANGED',
        'Late check-out: "(vacío)" → "2026-01-15 14:00"',
        'lateCheckOutAt',
        '(vacío)',
        '2026-01-15 14:00',
        undefined,
      );
    });

    it('clears it on edit with null', async () => {
      const withLate = { ...stored, lateCheckOutAt: new Date('2026-01-15T14:00:00.000Z') };
      prisma.reservation.findUnique.mockResolvedValue(withLate);
      prisma.reservation.update.mockResolvedValue(stored);

      await service.update('1', { lateCheckOutAt: null });

      expect(prisma.reservation.update).toHaveBeenCalledWith({
        where: { id: '1' },
        data: expect.objectContaining({ lateCheckOutAt: null }),
      });
      expect(eventsService.record).toHaveBeenCalledWith(
        '1',
        'FIELD_CHANGED',
        expect.any(String),
        'lateCheckOutAt',
        '2026-01-15 14:00',
        '(vacío)',
        undefined,
      );
    });

    it('records nothing when the same late check-out is re-submitted', async () => {
      const withLate = { ...stored, lateCheckOutAt: new Date('2026-01-15T14:00:00.000Z') };
      prisma.reservation.findUnique.mockResolvedValue(withLate);
      prisma.reservation.update.mockResolvedValue(withLate);

      await service.update('1', { lateCheckOutAt: '2026-01-15T14:00' });

      expect(eventsService.record).not.toHaveBeenCalled();
    });

    it('refuses to move checkOut past the stored late check-out', async () => {
      prisma.reservation.findUnique.mockResolvedValue({ ...stored, lateCheckOutAt: new Date('2026-01-15T14:00:00.000Z') });

      await expect(service.update('1', { checkOut: '2026-01-17' })).rejects.toThrow(BadRequestException);
      expect(prisma.reservation.update).not.toHaveBeenCalled();
    });
  });
});
