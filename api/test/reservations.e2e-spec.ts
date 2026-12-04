import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { AuthService } from '../src/auth/auth.service';
import { WhatsappService } from '../src/whatsapp/whatsapp.service';

const deliver = jest.fn().mockResolvedValue({ accepted: true, twilioSid: 'SM-e2e', status: 'queued' });

describe('ReservationsController (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessToken: string;

  beforeAll(async () => {
    // This file creates reservations with a guestPhone, which queues the check-in link over
    // WhatsApp. The dispatcher is off under tests, but stub the sender anyway so no test can
    // ever message a real number through Twilio.
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WhatsappService)
      .useValue({ deliver })
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    prisma = moduleRef.get(PrismaService);

    const email = 'e2e-reservations@labrisa.com.ar';
    const passwordHash = await bcrypt.hash('password123', 10);
    await prisma.adminUser.upsert({
      where: { email },
      update: {},
      create: { email, passwordHash },
    });

    const authService = moduleRef.get(AuthService);
    const { accessToken: token } = await authService.login(email, 'password123');
    accessToken = token;
  });

  afterAll(async () => {
    // Reservations created through the real ReservationsService.create() now have a
    // RESERVATION_CREATED event row pointing at them — delete those first, or the reservation
    // delete below violates the ReservationEvent -> Reservation foreign key.
    const createdReservations = await prisma.reservation.findMany({
      where: { guestName: { in: ['E2E Guest', 'Overlap E2E Guest'] } },
      select: { id: true },
    });
    await prisma.reservationEvent.deleteMany({
      where: { reservationId: { in: createdReservations.map((r) => r.id) } },
    });
    // And the WhatsApp messages queued for the ones created with a phone.
    await prisma.whatsappMessage.deleteMany({
      where: { reservationId: { in: createdReservations.map((r) => r.id) } },
    });
    await prisma.reservation.deleteMany({ where: { guestName: 'E2E Guest' } });
    await prisma.reservation.deleteMany({ where: { guestName: 'Overlap E2E Guest' } });
    // Guests synced from the emails these reservations were created with.
    const guestEmails = ['e2e-reservations-guest@example.com', 'only-email@example.com', 'edit-me@example.com'];
    await prisma.guestEvent.deleteMany({ where: { guest: { email: { in: guestEmails } } } });
    await prisma.reservation.updateMany({ where: { guest: { email: { in: guestEmails } } }, data: { guestId: null } });
    await prisma.guest.deleteMany({ where: { email: { in: guestEmails } } });
    await prisma.adminUser.deleteMany({ where: { email: 'e2e-reservations@labrisa.com.ar' } });
    await app.close();
  });

  it('creates, lists, and filters reservations by source', async () => {
    await request(app.getHttpServer())
      .post('/reservations')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        guestName: 'E2E Guest',
        guestEmail: 'e2e-reservations-guest@example.com',
        checkIn: '2026-02-01',
        checkOut: '2026-02-05',
        paxCount: 3,
        source: 'AIRBNB',
        totalAmount: 50000,
        currency: 'ARS',
      })
      .expect(201);

    const listResponse = await request(app.getHttpServer())
      .get('/reservations?source=AIRBNB')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(listResponse.body.some((r: { guestName: string }) => r.guestName === 'E2E Guest')).toBe(true);
  });

  it('rejects requests without a valid token', async () => {
    await request(app.getHttpServer()).get('/reservations').expect(401);
  });

  it('creates a reservation with a valid guest phone', async () => {
    await request(app.getHttpServer())
      .post('/reservations')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        guestName: 'E2E Guest',
        guestPhone: '+54 9 223 555-9999',
        checkIn: '2026-02-01',
        checkOut: '2026-02-05',
        paxCount: 3,
        source: 'AIRBNB',
        totalAmount: 50000,
        currency: 'ARS',
      })
      .expect(201);
  });

  it('rejects creating a reservation with an invalid guest phone', async () => {
    await request(app.getHttpServer())
      .post('/reservations')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        guestName: 'E2E Guest',
        guestPhone: 'not a phone number',
        checkIn: '2026-02-01',
        checkOut: '2026-02-05',
        paxCount: 3,
        source: 'AIRBNB',
        totalAmount: 50000,
        currency: 'ARS',
      })
      .expect(400);
  });

  it('finds overlapping reservations and respects excludeId', async () => {
    const first = await request(app.getHttpServer())
      .post('/reservations')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        guestName: 'Overlap E2E Guest',
        guestEmail: 'e2e-reservations-guest@example.com',
        checkIn: '2026-07-01',
        checkOut: '2026-07-10',
        paxCount: 2,
        source: 'DIRECT',
        totalAmount: 100000,
        currency: 'ARS',
      })
      .expect(201);

    const overlapResponse = await request(app.getHttpServer())
      .get('/reservations/check-overlap?checkIn=2026-07-05&checkOut=2026-07-08')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(overlapResponse.body.some((r: { id: string }) => r.id === first.body.id)).toBe(true);

    const excludedResponse = await request(app.getHttpServer())
      .get(`/reservations/check-overlap?checkIn=2026-07-05&checkOut=2026-07-08&excludeId=${first.body.id}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    expect(excludedResponse.body.some((r: { id: string }) => r.id === first.body.id)).toBe(false);
  });

  describe('POST /reservations/:id/send-initial-whatsapp', () => {
    async function createReservation(guestPhone?: string) {
      const response = await request(app.getHttpServer())
        .post('/reservations')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          guestName: 'E2E Guest',
          ...(guestPhone ? { guestPhone } : { guestEmail: 'e2e-reservations-guest@example.com' }),
          checkIn: '2026-11-01',
          checkOut: '2026-11-05',
          paxCount: 2,
          source: 'DIRECT',
          totalAmount: 100000,
          currency: 'ARS',
        })
        .expect(201);
      return response.body as { id: string; confirmationWhatsappSentAt: string | null };
    }

    async function pendingCheckinLinks(reservationId: string) {
      return prisma.whatsappMessage.findMany({
        where: { reservationId, kind: 'CHECKIN_LINK', status: 'pending' },
      });
    }

    it('queues the link on creation when there is a phone, without sending it yet', async () => {
      const created = await createReservation('+54 9 223 555-1234');

      const pending = await pendingCheckinLinks(created.id);
      expect(pending).toHaveLength(1);
      expect(pending[0].to).toBe('+54 9 223 555-1234');
      expect(deliver).not.toHaveBeenCalled();
      expect(created.confirmationWhatsappSentAt).toBeNull();
      const events = await prisma.reservationEvent.findMany({ where: { reservationId: created.id } });
      expect(events.map((e) => e.type)).toContain('WHATSAPP_SCHEDULED');
    });

    it('refuses a second link while one is waiting, and queues it again once that one is cancelled', async () => {
      const created = await createReservation('+54 9 223 555-1234');
      const [pending] = await pendingCheckinLinks(created.id);

      await request(app.getHttpServer())
        .post(`/reservations/${created.id}/send-initial-whatsapp`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(409);

      const aborted = await request(app.getHttpServer())
        .post(`/whatsapp-messages/${pending.id}/abort`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(201);
      expect(aborted.body.status).toBe('aborted');

      await request(app.getHttpServer())
        .post(`/whatsapp-messages/${pending.id}/abort`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(409);

      const response = await request(app.getHttpServer())
        .post(`/reservations/${created.id}/send-initial-whatsapp`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(201);
      expect(response.body.sent).toBe(true);
      expect(await pendingCheckinLinks(created.id)).toHaveLength(1);

      const detail = await request(app.getHttpServer())
        .get(`/reservations/${created.id}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect(detail.body.scheduledWhatsappMessages).toEqual([
        expect.objectContaining({ kind: 'CHECKIN_LINK', status: 'pending' }),
      ]);
    });

    it('requires authentication to cancel a WhatsApp message', async () => {
      await request(app.getHttpServer()).post('/whatsapp-messages/any-id/abort').expect(401);
    });

    it('returns 400 for a reservation without a phone', async () => {
      const created = await createReservation();

      await request(app.getHttpServer())
        .post(`/reservations/${created.id}/send-initial-whatsapp`)
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(400);
    });

    it('requires authentication', async () => {
      await request(app.getHttpServer()).post('/reservations/any-id/send-initial-whatsapp').expect(401);
    });
  });

  describe('guest contact: email or phone, at least one', () => {
    const base = {
      guestName: 'E2E Guest',
      checkIn: '2026-12-01',
      checkOut: '2026-12-05',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
    };

    it('saves a reservation with only an email (the phone left empty)', async () => {
      const response = await request(app.getHttpServer())
        .post('/reservations')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ ...base, guestEmail: 'only-email@example.com', guestPhone: '' })
        .expect(201);

      expect(response.body.guestEmail).toBe('only-email@example.com');
      expect(response.body.guestPhone).toBeNull();
    });

    it('saves a reservation with only a phone, storing the empty email as none', async () => {
      const response = await request(app.getHttpServer())
        .post('/reservations')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ ...base, guestEmail: '', guestPhone: '+54 9 223 555-1111' })
        .expect(201);

      expect(response.body.guestEmail).toBeNull();
      expect(response.body.guestPhone).toBe('+54 9 223 555-1111');
    });

    it('rejects a reservation with neither email nor phone', async () => {
      const response = await request(app.getHttpServer())
        .post('/reservations')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ ...base, guestEmail: '', guestPhone: '' })
        .expect(400);

      expect(JSON.stringify(response.body.message)).toContain('email o el teléfono');
    });

    it('rejects an edit that clears both, but allows an edit that leaves them alone', async () => {
      const created = await request(app.getHttpServer())
        .post('/reservations')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ ...base, guestEmail: 'edit-me@example.com' })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/reservations/${created.body.id}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ guestEmail: '', guestPhone: '' })
        .expect(400)
        .expect((res) => expect(JSON.stringify(res.body.message)).toContain('email o el teléfono'));

      await request(app.getHttpServer())
        .patch(`/reservations/${created.body.id}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ paxCount: 3 })
        .expect(200);
    });
  });

  describe('GET /reservations filtered by several statuses', () => {
    async function createWithStatus(status: string) {
      const created = await request(app.getHttpServer())
        .post('/reservations')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          guestName: 'E2E Guest',
          guestEmail: 'e2e-reservations-guest@example.com',
          checkIn: '2027-03-01',
          checkOut: '2027-03-03',
          paxCount: 2,
          source: 'OTHER',
          totalAmount: 1000,
          currency: 'ARS',
        })
        .expect(201);
      await prisma.reservation.update({ where: { id: created.body.id }, data: { status: status as never } });
      return created.body.id as string;
    }

    it('returns pending and confirmed reservations together, without cancelled or completed ones', async () => {
      const pending = await createWithStatus('PENDING');
      const confirmed = await createWithStatus('CONFIRMED');
      const cancelled = await createWithStatus('CANCELLED');
      const completed = await createWithStatus('COMPLETED');

      const response = await request(app.getHttpServer())
        .get('/reservations?source=OTHER&status=PENDING&status=CONFIRMED')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      const ids = response.body.map((r: { id: string }) => r.id);
      expect(ids).toEqual(expect.arrayContaining([pending, confirmed]));
      expect(ids).not.toContain(cancelled);
      expect(ids).not.toContain(completed);
    });

    it('still filters by a single status', async () => {
      const cancelled = await createWithStatus('CANCELLED');

      const response = await request(app.getHttpServer())
        .get('/reservations?source=OTHER&status=CANCELLED')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(response.body.every((r: { status: string }) => r.status === 'CANCELLED')).toBe(true);
      expect(response.body.map((r: { id: string }) => r.id)).toContain(cancelled);
    });

    it('rejects an unknown status', async () => {
      await request(app.getHttpServer())
        .get('/reservations?status=PENDING&status=NOPE')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(400);
    });
  });
});
