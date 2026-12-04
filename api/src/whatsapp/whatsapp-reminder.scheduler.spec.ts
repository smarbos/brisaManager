import { Test } from '@nestjs/testing';
import { SCHEDULE_CRON_OPTIONS } from '@nestjs/schedule/dist/schedule.constants';
import { WhatsappReminderSchedulerService } from './whatsapp-reminder.scheduler';
import { WhatsappOutboxService } from './whatsapp-outbox.service';
import { SettingsService } from '../settings/settings.service';
import { PrismaService } from '../prisma/prisma.service';

describe('WhatsappReminderSchedulerService', () => {
  let scheduler: WhatsappReminderSchedulerService;
  let prisma: { reservation: { findMany: jest.Mock; update: jest.Mock } };
  let outbox: { schedule: jest.Mock };
  let settingsService: { get: jest.Mock };

  const baseSettings = {
    reservationReminderDaysBefore: 3,
    depositReminderDaysAfter: 3,
  };

  beforeEach(async () => {
    prisma = { reservation: { findMany: jest.fn().mockResolvedValue([]), update: jest.fn() } };
    outbox = { schedule: jest.fn().mockResolvedValue({ id: 'wa-1' }) };
    settingsService = { get: jest.fn().mockResolvedValue(baseSettings) };

    const moduleRef = await Test.createTestingModule({
      providers: [
        WhatsappReminderSchedulerService,
        { provide: PrismaService, useValue: prisma },
        { provide: WhatsappOutboxService, useValue: outbox },
        { provide: SettingsService, useValue: settingsService },
      ],
    }).compile();

    scheduler = moduleRef.get(WhatsappReminderSchedulerService);
  });

  it('runs every day at 10 AM Argentina time, not in the server time zone', () => {
    const options = Reflect.getMetadata(SCHEDULE_CRON_OPTIONS, WhatsappReminderSchedulerService.prototype.handleDailyReminders);

    expect(options).toMatchObject({ cronTime: '0 10 * * *', timeZone: 'America/Argentina/Buenos_Aires' });
  });

  it('queues a reservation reminder, leaving the "sent" stamp to the actual send', async () => {
    prisma.reservation.findMany
      .mockResolvedValueOnce([
        { id: 'res-1', confirmationToken: 'tok-1', guestName: 'Jane', guestPhone: '+5491122334455', checkIn: new Date('2026-09-18'), checkOut: new Date('2026-09-20') },
      ])
      .mockResolvedValueOnce([]);

    await scheduler.handleDailyReminders();

    expect(outbox.schedule).toHaveBeenCalledWith({
      reservationId: 'res-1',
      kind: 'RESERVATION_REMINDER',
      phone: '+5491122334455',
      message: expect.objectContaining({
        variables: { '1': 'Jane', '2': '18/09/2026', '3': '20/09/2026', '4': 'tok-1' },
      }),
    });
    expect(prisma.reservation.update).not.toHaveBeenCalled();
    expect(prisma.reservation.findMany).toHaveBeenNthCalledWith(1, {
      where: expect.objectContaining({
        status: 'CONFIRMED',
        guestPhone: { not: null },
        reservationReminderSentAt: null,
        whatsappMessages: { none: { kind: 'RESERVATION_REMINDER', status: { in: ['pending', 'dispatching'] } } },
        checkIn: { gte: expect.any(Date), lt: expect.any(Date) },
      }),
    });
  });

  it('queues a deposit reminder, skipping reservations with one waiting or cancelled by staff', async () => {
    prisma.reservation.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: 'res-2', confirmationToken: 'tok-2', guestName: 'John', guestPhone: '+5491122334455', checkIn: new Date('2026-09-18') },
      ]);

    await scheduler.handleDailyReminders();

    expect(outbox.schedule).toHaveBeenCalledWith({
      reservationId: 'res-2',
      kind: 'DEPOSIT_REMINDER',
      phone: '+5491122334455',
      message: expect.objectContaining({ variables: { '1': 'John', '2': '18/09/2026', '3': 'tok-2' } }),
    });
    expect(prisma.reservation.findMany).toHaveBeenNthCalledWith(2, {
      where: expect.objectContaining({
        status: { notIn: ['CANCELLED', 'COMPLETED'] },
        guestPhone: { not: null },
        askForPayment: true,
        confirmationPaymentReceivedAt: null,
        depositReminderSentAt: null,
        whatsappMessages: {
          none: {
            kind: 'DEPOSIT_REMINDER',
            OR: [{ status: { in: ['pending', 'dispatching'] } }, { status: 'aborted', staffRequested: false }],
          },
        },
        // Counted from the first message, email or WhatsApp, so guests with only a phone get it too.
        OR: [
          { confirmationEmailSentAt: { not: null, lte: expect.any(Date) } },
          { confirmationWhatsappSentAt: { not: null, lte: expect.any(Date) } },
        ],
        checkIn: { gte: expect.any(Date) },
      }),
    });
  });

  it('continues with the remaining reservations when queuing one throws', async () => {
    prisma.reservation.findMany
      .mockResolvedValueOnce([
        { id: 'res-1', confirmationToken: 'tok-1', guestName: 'Jane', guestPhone: '+5491122334455', checkIn: new Date('2026-09-18'), checkOut: new Date('2026-09-20') },
        { id: 'res-2', confirmationToken: 'tok-2', guestName: 'Bob', guestPhone: '+5491122334455', checkIn: new Date('2026-09-18'), checkOut: new Date('2026-09-20') },
      ])
      .mockResolvedValueOnce([]);
    outbox.schedule.mockRejectedValueOnce(new Error('boom'));

    await scheduler.handleDailyReminders();

    expect(outbox.schedule).toHaveBeenCalledTimes(2);
    expect(outbox.schedule).toHaveBeenLastCalledWith(expect.objectContaining({ reservationId: 'res-2' }));
  });

  it('logs and does not throw when settingsService.get() rejects', async () => {
    settingsService.get.mockRejectedValue(new Error('settings unavailable'));

    await expect(scheduler.handleDailyReminders()).resolves.toBeUndefined();
  });
});
