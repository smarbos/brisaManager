export type ReservationSource = 'BOOKING' | 'AIRBNB' | 'DIRECT' | 'OTHER';
export type ReservationStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED';

export type WhatsappMessageKind = 'CHECKIN_LINK' | 'RESERVATION_REMINDER' | 'DEPOSIT_REMINDER';

// The latest send of one WhatsApp message kind. `status` is a Twilio MessageStatus, or
// "rejected" when Twilio refused it outright (or it never reached Twilio).
export interface WhatsappMessageStatus {
  id?: string;
  kind: WhatsappMessageKind;
  status: string;
  errorCode: string | null;
  createdAt?: string;
}

// A WhatsApp message in the outbox: "pending" until sendAt (cancellable), then "dispatching"
// for the moment it takes to go out.
export interface ScheduledWhatsappMessage {
  id: string;
  kind: WhatsappMessageKind;
  status: 'pending' | 'dispatching';
  sendAt: string;
}

export type DocumentType = 'DNI' | 'PASAPORTE';

export interface GuestDocument {
  type: DocumentType;
  // ISO 3166-1 alpha-2; always AR for a DNI.
  country: string;
  number: string;
}

// How the API reports a stored identity document: lists only ever get the masked form
// ("DNI ···678"); detail responses also carry the decrypted `document`.
export interface DocumentFields {
  documentType?: DocumentType | null;
  documentCountry?: string | null;
  documentMasked?: string | null;
  // The stored value couldn't be decrypted (wrong key or corrupt data).
  documentUnreadable?: boolean;
  // Detail responses only.
  document?: GuestDocument | null;
}

export interface Reservation extends DocumentFields {
  id: string;
  guestName: string;
  guestPhone?: string | null;
  guestEmail?: string | null;
  checkIn: string;
  checkOut: string;
  // A late check-out agreed with the guest: the property's wall-clock day and time, stored with
  // UTC components ("2026-12-01T15:00:00.000Z" means 15:00 at the house). See lib/occupancy.ts.
  lateCheckOutAt?: string | null;
  paxCount: number;
  source: ReservationSource;
  externalReference?: string;
  totalAmount: number;
  currency: string;
  status: ReservationStatus;
  notes?: string;
  confirmationToken: string;
  // What the guest is asked to transfer to us.
  askForPayment: boolean;
  askForDeposit: boolean;
  datesConfirmedAt?: string | null;
  contractAcceptedAt?: string | null;
  contractAcceptedName?: string | null;
  confirmationPaymentReceivedAt?: string | null;
  depositReceivedAt?: string | null;
  depositReturnedAt?: string | null;
  confirmationEmailSentAt?: string | null;
  confirmationWhatsappSentAt?: string | null;
  finalConfirmationEmailSentAt?: string | null;
  cancellationEmailSentAt?: string | null;
  missingFromChannelAt?: string | null;
  // Computed by the API (list and detail): messages whose latest send was rejected or
  // undelivered and still matter.
  whatsappIssues?: WhatsappMessageStatus[];
  // Detail only: the latest send of each message kind.
  whatsappMessages?: WhatsappMessageStatus[];
  // Detail only: WhatsApp messages still waiting their 5 minutes (or going out right now).
  scheduledWhatsappMessages?: ScheduledWhatsappMessage[];
  // Detail only: the linked guest's marketing opt-in date, or null.
  guestMarketingConsentAt?: string | null;
}

export interface ReservationEvent {
  id: string;
  type: string;
  detail?: string | null;
  field?: string | null;
  oldValue?: string | null;
  newValue?: string | null;
  actor?: string | null;
  createdAt: string;
}
