import { Injectable, Logger } from '@nestjs/common';
import Twilio from 'twilio';
import { normalizePhoneForWhatsapp } from './phone-normalizer';
import { WhatsappMessage } from '@prisma/client';
import type { WhatsappSendOutcome } from './whatsapp-delivery.service';
import { whatsappStatusCallbackUrl } from './whatsapp-message-status';

@Injectable()
export class WhatsappService {
  private readonly logger = new Logger(WhatsappService.name);
  private readonly from = process.env.TWILIO_WHATSAPP_FROM as string;
  private client: ReturnType<typeof Twilio> | null = null;

  // Twilio's constructor throws synchronously on a malformed TWILIO_ACCOUNT_SID (e.g. a
  // value that doesn't start with "AC"). Since this class is instantiated by Nest's DI
  // container at app boot, constructing the client eagerly as a property initializer
  // would let a bad env var crash the entire API over what's supposed to be an optional,
  // never-blocking notification channel. So construction is deferred to first use and
  // wrapped so a failure is logged and turned into a plain `null`, never a thrown error.
  private getClient(): ReturnType<typeof Twilio> | null {
    if (this.client) {
      return this.client;
    }
    try {
      this.client = Twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
      return this.client;
    } catch (error) {
      this.logger.error(`Failed to construct Twilio client: ${(error as Error).message}`);
      return null;
    }
  }

  // Sends one outbox message that WhatsappDispatcherService has claimed — a Meta-approved
  // template (Twilio Content API) or, stored when no template SID was configured, its freeform
  // text (Twilio Sandbox, local dev; freeform only delivers within 24h of the guest's last
  // message). Never throws: every failure comes back as a not-accepted outcome. Messages are
  // queued through WhatsappOutboxService, never sent from here directly.
  async deliver(entry: WhatsappMessage): Promise<WhatsappSendOutcome> {
    const content = entry.contentSid
      ? { contentSid: entry.contentSid, contentVariables: entry.contentVariables ?? '{}' }
      : { body: entry.body ?? '' };
    return this.attemptSend(entry.to ?? '', content);
  }

  private async attemptSend(
    rawPhone: string,
    content: { body: string } | { contentSid: string; contentVariables: string },
  ): Promise<WhatsappSendOutcome> {
    const guestAddress = normalizePhoneForWhatsapp(rawPhone);
    if (!guestAddress) {
      this.logger.warn(`Could not normalize phone number for WhatsApp: ${rawPhone}`);
      return { accepted: false, errorCode: null, errorMessage: 'Teléfono inválido para WhatsApp' };
    }

    // Debug mode must never reach a real guest: everything goes to WHATSAPP_DEBUG_RECIPIENT, and
    // without a usable one nothing is sent. There's no hardcoded fallback number, unlike email.
    const debugMode = process.env.DEBUG_MODE === 'true';
    const to = debugMode ? normalizePhoneForWhatsapp(process.env.WHATSAPP_DEBUG_RECIPIENT ?? '') : guestAddress;
    if (!to) {
      this.logger.warn('Debug mode is on without a valid WHATSAPP_DEBUG_RECIPIENT: WhatsApp message not sent.');
      return {
        accepted: false,
        errorCode: null,
        errorMessage: 'Modo debug: no se envió (falta un WHATSAPP_DEBUG_RECIPIENT válido)',
      };
    }

    const client = this.getClient();
    if (!client) {
      return { accepted: false, errorCode: null, errorMessage: 'El cliente de Twilio no está configurado' };
    }

    // Only registered when there's a public https callback URL — see whatsappStatusCallbackUrl().
    const statusCallback = whatsappStatusCallbackUrl();

    try {
      const message = await client.messages.create({
        from: this.from,
        to,
        ...content,
        ...(statusCallback ? { statusCallback } : {}),
      });
      return { accepted: true, twilioSid: message.sid, status: message.status ?? 'queued' };
    } catch (error) {
      this.logger.error(`Failed to send WhatsApp message to ${to}: ${(error as Error).message}`);
      // Twilio's RestException carries its numeric error code (e.g. 63016) on `.code`.
      const code = (error as { code?: unknown }).code;
      return {
        accepted: false,
        errorCode: typeof code === 'number' || typeof code === 'string' ? String(code) : null,
        errorMessage: (error as Error).message,
      };
    }
  }
}
