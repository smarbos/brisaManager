const createMock = jest.fn();
const mockTwilioConstructor = jest.fn().mockImplementation(() => ({ messages: { create: createMock } }));

jest.mock('twilio', () => mockTwilioConstructor);

import { WhatsappMessage } from '@prisma/client';
import { WhatsappService } from './whatsapp.service';

// An outbox entry as the dispatcher hands it over: a freeform body unless a template is given.
function entry(overrides: Partial<WhatsappMessage> = {}): WhatsappMessage {
  return {
    id: 'wa-1',
    reservationId: 'res-1',
    kind: 'CHECKIN_LINK',
    twilioSid: null,
    status: 'dispatching',
    errorCode: null,
    errorMessage: null,
    to: '+54 9 11 2233-4455',
    contentSid: null,
    contentVariables: null,
    body: 'Hola!',
    staffRequested: false,
    sendAt: new Date(),
    sentAt: null,
    abortedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

const template = {
  contentSid: 'HX123',
  contentVariables: JSON.stringify({ '1': 'María', '2': 'tok-1' }),
  body: null,
};

describe('WhatsappService.deliver', () => {
  let service: WhatsappService;
  const originalEnv = process.env;

  afterEach(() => {
    process.env = originalEnv;
  });

  beforeEach(() => {
    createMock.mockReset();
    mockTwilioConstructor.mockClear();
    mockTwilioConstructor.mockImplementation(() => ({ messages: { create: createMock } }));
    process.env = { ...originalEnv, DEBUG_MODE: 'false' };
    delete process.env.WHATSAPP_DEBUG_RECIPIENT;
    process.env.TWILIO_ACCOUNT_SID = 'ACtest';
    process.env.TWILIO_AUTH_TOKEN = 'test-token';
    process.env.TWILIO_WHATSAPP_FROM = 'whatsapp:+14155238886';
    // No https origin: no statusCallback, so these tests see Twilio's call exactly as sent.
    delete process.env.API_ORIGIN;
    service = new WhatsappService();
  });

  it('sends a freeform body to the normalized phone and returns the accepted outcome', async () => {
    createMock.mockResolvedValue({ sid: 'SM123', status: 'queued' });

    const outcome = await service.deliver(entry());

    expect(outcome).toEqual({ accepted: true, twilioSid: 'SM123', status: 'queued' });
    expect(createMock).toHaveBeenCalledWith({
      from: 'whatsapp:+14155238886',
      to: 'whatsapp:+5491122334455',
      body: 'Hola!',
    });
  });

  it('sends a stored template with its variables and no body', async () => {
    createMock.mockResolvedValue({ sid: 'SM123' });

    const outcome = await service.deliver(entry(template));

    expect(outcome).toEqual({ accepted: true, twilioSid: 'SM123', status: 'queued' });
    expect(createMock).toHaveBeenCalledWith({
      from: 'whatsapp:+14155238886',
      to: 'whatsapp:+5491122334455',
      contentSid: 'HX123',
      contentVariables: JSON.stringify({ '1': 'María', '2': 'tok-1' }),
    });
  });

  it('rejects an invalid phone without calling Twilio', async () => {
    const outcome = await service.deliver(entry({ to: 'not a phone number' }));

    expect(outcome).toEqual({ accepted: false, errorCode: null, errorMessage: 'Teléfono inválido para WhatsApp' });
    expect(createMock).not.toHaveBeenCalled();
  });

  it("returns Twilio's refusal with its error code", async () => {
    createMock.mockRejectedValue(Object.assign(new Error('Not a WhatsApp number'), { code: 63003 }));

    const outcome = await service.deliver(entry());

    expect(outcome).toEqual({ accepted: false, errorCode: '63003', errorMessage: 'Not a WhatsApp number' });
  });

  it('does not throw when the Twilio client fails to construct', async () => {
    mockTwilioConstructor.mockImplementationOnce(() => {
      throw new Error('Authentication Error - invalid username');
    });

    const outcome = await service.deliver(entry());

    expect(outcome.accepted).toBe(false);
    expect(createMock).not.toHaveBeenCalled();
  });

  it('does not attempt to construct the Twilio client during instantiation', () => {
    mockTwilioConstructor.mockClear();

    new WhatsappService();

    expect(mockTwilioConstructor).not.toHaveBeenCalled();
  });

  it('registers the status callback only for an https API origin', async () => {
    createMock.mockResolvedValue({ sid: 'SM123' });
    process.env.API_ORIGIN = 'https://api.labrisa.com.ar/';

    await service.deliver(entry());

    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ statusCallback: 'https://api.labrisa.com.ar/webhooks/twilio/whatsapp-status' }),
    );

    createMock.mockClear();
    process.env.API_ORIGIN = 'http://localhost:3001';

    await service.deliver(entry());

    expect(createMock.mock.calls[0][0]).not.toHaveProperty('statusCallback');
  });

  describe('debug mode', () => {
    beforeEach(() => {
      process.env.DEBUG_MODE = 'true';
      createMock.mockResolvedValue({ sid: 'SM123', status: 'queued' });
    });

    it('sends to WHATSAPP_DEBUG_RECIPIENT instead of the guest', async () => {
      process.env.WHATSAPP_DEBUG_RECIPIENT = '+54 9 223 555-0101';

      const outcome = await service.deliver(entry(template));

      expect(outcome.accepted).toBe(true);
      expect(createMock).toHaveBeenCalledTimes(1);
      expect(createMock).toHaveBeenCalledWith(expect.objectContaining({ to: 'whatsapp:+5492235550101' }));
    });

    it.each([undefined, '', 'not a phone'])('sends nothing when the debug recipient is %p', async (recipient) => {
      if (recipient !== undefined) process.env.WHATSAPP_DEBUG_RECIPIENT = recipient;

      const outcome = await service.deliver(entry(template));

      expect(outcome).toEqual({
        accepted: false,
        errorCode: null,
        errorMessage: expect.stringContaining('Modo debug'),
      });
      expect(createMock).not.toHaveBeenCalled();
    });

    it('still rejects an invalid guest phone', async () => {
      process.env.WHATSAPP_DEBUG_RECIPIENT = '+54 9 223 555-0101';

      const outcome = await service.deliver(entry({ to: 'not a phone number' }));

      expect(outcome.accepted).toBe(false);
      expect(createMock).not.toHaveBeenCalled();
    });

    it('ignores the debug recipient when debug mode is off', async () => {
      process.env.DEBUG_MODE = 'false';
      process.env.WHATSAPP_DEBUG_RECIPIENT = '+54 9 223 555-0101';

      await service.deliver(entry());

      expect(createMock).toHaveBeenCalledWith(expect.objectContaining({ to: 'whatsapp:+5491122334455' }));
    });
  });
});
