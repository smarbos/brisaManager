import { Controller, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { WhatsappOutboxService } from './whatsapp-outbox.service';

// Staff cancelling a WhatsApp message during its 5-minute wait.
@UseGuards(JwtAuthGuard)
@Controller('whatsapp-messages')
export class WhatsappMessagesController {
  constructor(private readonly outbox: WhatsappOutboxService) {}

  @Post(':id/abort')
  abort(@Param('id') id: string) {
    return this.outbox.abort(id);
  }
}
