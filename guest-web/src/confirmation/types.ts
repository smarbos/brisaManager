export interface GuestReservation {
  guestName: string;
  checkIn: string;
  checkOut: string;
  paxCount: number;
  // Where the reservation was booked.
  source: 'BOOKING' | 'AIRBNB' | 'DIRECT' | 'OTHER';
  totalAmount: number;
  confirmationPaymentAmount: number;
  // null when the admin configured a fixed amount instead of a percentage for this fee.
  confirmationPaymentPercentage: number | null;
  // A fixed fee is always in pesos; a percentage is in the reservation's currency.
  confirmationPaymentCurrency: string;
  currency: string;
  // What the guest is asked to transfer; nothing else about a payment is shown.
  askForPayment: boolean;
  askForDeposit: boolean;
  datesConfirmedAt: string | null;
  contractAcceptedAt: string | null;
  contractAcceptedName: string | null;
  contractSnapshot: string | null;
  confirmationPaymentReceivedAt: string | null;
  depositReceivedAt: string | null;
  houseRulesText: string;
  paymentInstructions: string;
  depositInstructions: string;
  confirmationStepText: string;
  bankAccountHolder: string;
  bankCuil: string;
  bankAccountNumber: string;
  bankCbu: string;
  bankAlias: string;
  bankName: string;
  securityDepositAmount: number;
  securityDepositCurrency: string;
}
