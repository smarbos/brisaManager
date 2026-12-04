import { WhatsappDispatcherService } from './whatsapp-dispatcher.service';

describe('WhatsappDispatcherService', () => {
  let prisma: { whatsappMessage: { findMany: jest.Mock; updateMany: jest.Mock } };
  let whatsapp: { deliver: jest.Mock };
  let outbox: { recordDelivery: jest.Mock };
  let dispatcher: WhatsappDispatcherService;
  const savedFlag = process.env.WHATSAPP_DISPATCHER_ENABLED;

  beforeEach(() => {
    process.env.WHATSAPP_DISPATCHER_ENABLED = 'true';
    prisma = { whatsappMessage: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() } };
    whatsapp = { deliver: jest.fn().mockResolvedValue({ accepted: true, twilioSid: 'SM1', status: 'queued' }) };
    outbox = { recordDelivery: jest.fn() };
    dispatcher = new WhatsappDispatcherService(prisma as never, whatsapp as never, outbox as never);
  });

  afterAll(() => {
    process.env.WHATSAPP_DISPATCHER_ENABLED = savedFlag;
  });

  it('claims each due pending message, sends it and records the outcome', async () => {
    const due = { id: 'wa-1', status: 'pending' };
    prisma.whatsappMessage.findMany.mockResolvedValue([due]);
    prisma.whatsappMessage.updateMany.mockResolvedValue({ count: 1 });

    await dispatcher.tick();

    expect(prisma.whatsappMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'pending', sendAt: { lte: expect.any(Date) } } }),
    );
    expect(prisma.whatsappMessage.updateMany).toHaveBeenCalledWith({
      where: { id: 'wa-1', status: 'pending' },
      data: { status: 'dispatching' },
    });
    expect(whatsapp.deliver).toHaveBeenCalledWith(due);
    expect(outbox.recordDelivery).toHaveBeenCalledWith(due, { accepted: true, twilioSid: 'SM1', status: 'queued' });
  });

  it('skips a message cancelled (or claimed) between the read and the claim', async () => {
    prisma.whatsappMessage.findMany.mockResolvedValue([{ id: 'wa-1' }]);
    prisma.whatsappMessage.updateMany.mockResolvedValue({ count: 0 });

    await dispatcher.tick();

    expect(whatsapp.deliver).not.toHaveBeenCalled();
  });

  it('keeps going after one message throws', async () => {
    prisma.whatsappMessage.findMany.mockResolvedValue([{ id: 'wa-1' }, { id: 'wa-2' }]);
    prisma.whatsappMessage.updateMany.mockResolvedValue({ count: 1 });
    whatsapp.deliver.mockRejectedValueOnce(new Error('boom'));

    await dispatcher.tick();

    expect(whatsapp.deliver).toHaveBeenCalledTimes(2);
    expect(outbox.recordDelivery).toHaveBeenCalledTimes(1);
  });

  it('does nothing under tests unless enabled', async () => {
    delete process.env.WHATSAPP_DISPATCHER_ENABLED;

    await dispatcher.tick();

    expect(prisma.whatsappMessage.findMany).not.toHaveBeenCalled();
  });
});
