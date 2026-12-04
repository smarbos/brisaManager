import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { WhatsappService } from './whatsapp.service';
import { DISPATCHING_STATUS, PENDING_STATUS, WhatsappOutboxService } from './whatsapp-outbox.service';

const BATCH_SIZE = 20;

// Sends WhatsApp messages whose 5-minute wait is over. Each is claimed with a conditional update
// (pending → dispatching) first, so it goes out at most once even if staff cancel it at the same
// moment or two ticks overlap. Same shape as EmailDispatcherService.
@Injectable()
export class WhatsappDispatcherService {
  private readonly logger = new Logger(WhatsappDispatcherService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly whatsappService: WhatsappService,
    private readonly outbox: WhatsappOutboxService,
  ) {}

  // Off under tests unless WHATSAPP_DISPATCHER_ENABLED=true, for the same reason as the email
  // dispatcher: e2e suites share a database, and this would send whatever it finds due there.
  private enabled(): boolean {
    return process.env.NODE_ENV !== 'test' || process.env.WHATSAPP_DISPATCHER_ENABLED === 'true';
  }

  @Cron(CronExpression.EVERY_30_SECONDS)
  async tick(): Promise<void> {
    if (this.running || !this.enabled()) {
      return;
    }
    this.running = true;
    try {
      const due = await this.prisma.whatsappMessage.findMany({
        where: { status: PENDING_STATUS, sendAt: { lte: new Date() } },
        orderBy: { sendAt: 'asc' },
        take: BATCH_SIZE,
      });

      for (const entry of due) {
        try {
          const { count } = await this.prisma.whatsappMessage.updateMany({
            where: { id: entry.id, status: PENDING_STATUS },
            data: { status: DISPATCHING_STATUS },
          });
          if (count === 0) {
            continue;
          }
          const outcome = await this.whatsappService.deliver(entry);
          await this.outbox.recordDelivery(entry, outcome);
        } catch (error) {
          this.logger.error(`Dispatching WhatsApp ${entry.id} failed: ${(error as Error).message}`);
        }
      }
    } catch (error) {
      this.logger.error(`WhatsApp dispatch tick failed: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }
}
