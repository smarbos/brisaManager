// Fixed values the /ayuda page states as facts. Each one mirrors a value in the API that the
// admin can't import; the comment says where it lives. Change it here when that one changes, so
// the help page never states an old number. Values the admin does have (channel payment
// defaults, the agenda's day count) are imported from their own modules instead.

// Guest emails, campaign emails and "Reenviar" copies wait this long in the outbox before they
// go out, and can be aborted on Emails meanwhile. api: email-outbox.service.ts
// DEFAULT_SEND_DELAY_MS (the server can override it, but production uses the default).
export const EMAIL_WAIT_MINUTES = 5;

// Every WhatsApp to a guest (link, reminders, payment request) waits this long before it goes out,
// and can be cancelled on the reservation meanwhile. api: whatsapp-outbox.service.ts
// DEFAULT_SEND_DELAY_MS (WHATSAPP_SEND_DELAY_MS can override it; production uses the default).
export const WHATSAPP_WAIT_MINUTES = 5;

// The guest's check-in link stops working this many days after check-out.
// api: public-reservations.service.ts TOKEN_VALID_DAYS_AFTER_CHECKOUT
export const GUEST_LINK_DAYS_AFTER_CHECKOUT = 30;

// Payment receipts are deleted this many days after check-out (or earlier, once the deposit is
// marked returned and the stay is over). api: reservation-images-retention.service.ts
export const RECEIPTS_DAYS_AFTER_CHECKOUT = 30;

// Both WhatsApp reminders go out in one daily run at this hour, Argentina time.
// api: whatsapp-reminder.scheduler.ts @Cron('0 10 * * *')
export const WHATSAPP_REMINDERS_HOUR = 10;

// How often the Booking.com/Airbnb iCal calendars are checked. api: channel-sync-scheduler.service.ts
export const CHANNEL_SYNC_EVERY_MINUTES = 30;

// How often changes made directly in Google Calendar are brought in.
// api: google-calendar-scheduler.service.ts
export const GOOGLE_CALENDAR_PULL_EVERY_MINUTES = 5;

// A sensor device with no news for this long raises a "Dispositivo sin conexión" notification.
// api: ambient.service.ts DEVICE_OFFLINE_THRESHOLD_MS
export const DEVICE_OFFLINE_MINUTES = 12;

// "Probar sirena" sounds on the device's next check-in with the server, at most this long.
// ambient-control firmware HEARTBEAT_INTERVAL_MS, as SensorsPage also says.
export const SIREN_TEST_MAX_MINUTES = 5;

// Who to ask when something isn't covered or keeps failing.
export const ESCALATION_CONTACT = 'Damián';
