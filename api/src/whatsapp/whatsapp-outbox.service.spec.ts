import { ConflictException, NotFoundException } from '@nestjs/common';
import { WhatsappOutboxService, whatsappSendDelayMs } from './whatsapp-outbox.service';

describe('WhatsappOutboxService', () => {
  let prisma: {
    whatsappMessage: { create: jest.Mock; findUnique: jest.Mock; updateMany: jest.Mock; update: jest.Mock; count: jest.Mock };
    reservation: { update: jest.Mock };
  };
  let events: { record: jest.Mock };
  let outbox: WhatsappOutboxService;
  const originalDelay = process.env.WHATSAPP_SEND_DELAY_MS;

  const message = {
    templateSid: 'HX123',
    variables: { '1': 'María', '2': 'tok-1' },
    fallbackBody: 'Hola María',
  };

  beforeEach(() => {
    delete process.env.WHATSAPP_SEND_DELAY_MS;
    prisma = {
      whatsappMessage: {
        create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'wa-1', ...data })),
        findUnique: jest.fn(),
        updateMany: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
        count: jest.fn(),
      },
      reservation: { update: jest.fn().mockResolvedValue({}) },
    };
    events = { record: jest.fn() };
    outbox = new WhatsappOutboxService(prisma as never, events as never);
  });

  afterAll(() => {
    process.env.WHATSAPP_SEND_DELAY_MS = originalDelay;
  });

  describe('schedule', () => {
    it('stores the template as pending for 5 minutes and records it on the reservation', async () => {
      const before = Date.now();

      const entry = await outbox.schedule({ reservationId: 'res-1', kind: 'CHECKIN_LINK', phone: '+5491122334455', message });

      const data = prisma.whatsappMessage.create.mock.calls[0][0].data;
      expect(data).toMatchObject({
        reservationId: 'res-1',
        kind: 'CHECKIN_LINK',
        status: 'pending',
        to: '+5491122334455',
        contentSid: 'HX123',
        contentVariables: JSON.stringify(message.variables),
        staffRequested: false,
      });
      expect(data).not.toHaveProperty('body');
      expect(data.sendAt.getTime()).toBeGreaterThanOrEqual(before + 5 * 60 * 1000);
      expect(entry).not.toBeNull();
      expect(events.record).toHaveBeenCalledWith('res-1', 'WHATSAPP_SCHEDULED', 'Link de check-in');
    });

    it('stores the freeform text when no template SID is configured', async () => {
      await outbox.schedule({
        reservationId: 'res-1',
        kind: 'DEPOSIT_REMINDER',
        phone: '+5491122334455',
        message: { ...message, templateSid: undefined },
        staffRequested: true,
      });

      const data = prisma.whatsappMessage.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ body: 'Hola María', staffRequested: true });
      expect(data).not.toHaveProperty('contentSid');
    });

    it('returns null instead of throwing when storing fails', async () => {
      prisma.whatsappMessage.create.mockRejectedValue(new Error('db down'));

      await expect(
        outbox.schedule({ reservationId: 'res-1', kind: 'CHECKIN_LINK', phone: '+5491122334455', message }),
      ).resolves.toBeNull();
    });

    it('uses WHATSAPP_SEND_DELAY_MS when set', () => {
      process.env.WHATSAPP_SEND_DELAY_MS = '1000';
      expect(whatsappSendDelayMs()).toBe(1000);
      process.env.WHATSAPP_SEND_DELAY_MS = 'nonsense';
      expect(whatsappSendDelayMs()).toBe(5 * 60 * 1000);
    });
  });

  describe('abort', () => {
    it('cancels a pending message and records it', async () => {
      prisma.whatsappMessage.findUnique
        .mockResolvedValueOnce({ id: 'wa-1', reservationId: 'res-1', kind: 'DEPOSIT_REMINDER', status: 'pending' })
        .mockResolvedValueOnce({ id: 'wa-1', status: 'aborted' });
      prisma.whatsappMessage.updateMany.mockResolvedValue({ count: 1 });

      const result = await outbox.abort('wa-1');

      expect(prisma.whatsappMessage.updateMany).toHaveBeenCalledWith({
        where: { id: 'wa-1', status: 'pending' },
        data: { status: 'aborted', abortedAt: expect.any(Date) },
      });
      expect(events.record).toHaveBeenCalledWith('res-1', 'WHATSAPP_ABORTED', 'Recordatorio de pago');
      expect(result).toEqual({ id: 'wa-1', status: 'aborted' });
    });

    it('refuses once the message is no longer pending', async () => {
      prisma.whatsappMessage.findUnique.mockResolvedValue({ id: 'wa-1', reservationId: 'res-1', kind: 'CHECKIN_LINK' });
      prisma.whatsappMessage.updateMany.mockResolvedValue({ count: 0 });

      await expect(outbox.abort('wa-1')).rejects.toBeInstanceOf(ConflictException);
      expect(events.record).not.toHaveBeenCalled();
    });

    it('404s for an unknown message', async () => {
      prisma.whatsappMessage.findUnique.mockResolvedValue(null);

      await expect(outbox.abort('nope')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('recordDelivery', () => {
    const entry = (overrides: object = {}) =>
      ({ id: 'wa-1', reservationId: 'res-1', kind: 'CHECKIN_LINK', staffRequested: false, ...overrides }) as never;

    it('on acceptance stores the Twilio SID, stamps the reservation and records the sent event', async () => {
      await outbox.recordDelivery(entry(), { accepted: true, twilioSid: 'SM1', status: 'queued' });

      expect(prisma.whatsappMessage.update).toHaveBeenCalledWith({
        where: { id: 'wa-1' },
        data: { status: 'queued', twilioSid: 'SM1', sentAt: expect.any(Date) },
      });
      expect(prisma.reservation.update).toHaveBeenCalledWith({
        where: { id: 'res-1' },
        data: { confirmationWhatsappSentAt: expect.any(Date) },
      });
      expect(events.record).toHaveBeenCalledWith('res-1', 'INITIAL_WHATSAPP_SENT');
    });

    it('on refusal marks it rejected and records the failure with its reason', async () => {
      await outbox.recordDelivery(entry(), { accepted: false, errorCode: '63003', errorMessage: 'Not a WhatsApp number' });

      expect(prisma.whatsappMessage.update).toHaveBeenCalledWith({
        where: { id: 'wa-1' },
        data: { status: 'rejected', errorCode: '63003', errorMessage: 'Not a WhatsApp number' },
      });
      expect(prisma.reservation.update).not.toHaveBeenCalled();
      expect(events.record).toHaveBeenCalledWith('res-1', 'INITIAL_WHATSAPP_FAILED', 'Not a WhatsApp number');
    });

    it('records PAYMENT_REQUEST_SENT only for a staff-requested payment reminder', async () => {
      await outbox.recordDelivery(entry({ kind: 'DEPOSIT_REMINDER', staffRequested: true }), {
        accepted: true,
        twilioSid: 'SM1',
        status: 'queued',
      });
      expect(prisma.reservation.update).toHaveBeenCalledWith({
        where: { id: 'res-1' },
        data: { depositReminderSentAt: expect.any(Date) },
      });
      expect(events.record).toHaveBeenCalledWith('res-1', 'PAYMENT_REQUEST_SENT');

      events.record.mockClear();
      await outbox.recordDelivery(entry({ kind: 'DEPOSIT_REMINDER' }), { accepted: true, twilioSid: 'SM2', status: 'queued' });
      expect(events.record).not.toHaveBeenCalled();
    });

    it('stamps reservationReminderSentAt for the reservation reminder', async () => {
      await outbox.recordDelivery(entry({ kind: 'RESERVATION_REMINDER' }), { accepted: true, twilioSid: 'SM1', status: 'queued' });

      expect(prisma.reservation.update).toHaveBeenCalledWith({
        where: { id: 'res-1' },
        data: { reservationReminderSentAt: expect.any(Date) },
      });
    });

    it('applies no effects when recording the outcome fails', async () => {
      prisma.whatsappMessage.update.mockRejectedValue(new Error('db down'));

      await expect(
        outbox.recordDelivery(entry(), { accepted: true, twilioSid: 'SM1', status: 'queued' }),
      ).resolves.toBeUndefined();
      expect(prisma.reservation.update).not.toHaveBeenCalled();
    });
  });
});
