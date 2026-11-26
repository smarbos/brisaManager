# Design: /ayuda — help page for the reservations team

## Intent

The people who handle reservations day to day need one place in the admin that explains the
system as they see it: what each screen is for, how to do each task, what the system then does
on its own (messages, reminders, confirmations) and, just as important, what it does **not** do,
so nobody assumes something happened that didn't.

The system changes often, so the page has to be easy to keep true.

## Audience and scope

- **For:** the reservations team, in Spanish (es-AR, "vos"), plain words, no technical terms.
- **Only what's in the UI:** the admin, the guest check-in page as the guest sees it, and the
  Chrome extension's buttons and panel. Settings means the **Configuración** page.
- **Out of scope (non-goals):** the server, `.env`, deploys, DNS, Twilio/Resend/Google dashboards,
  API endpoints, how the code works. Where something depends on server setup (e.g. debug mode),
  the page says what the team will *see* and "si pasa esto, avisá a Damián", nothing more.
- **Anti-goals:** a page that states something the system doesn't do; real guest data, phone
  numbers, bank details or secrets in the text (the repo is public); a wall of text nobody reads.

## Approaches considered

- **A. A page built into the admin (chosen).** `/ayuda` as a React page in admin-web, content
  written in TSX. No new dependency, same look as the rest of the admin, and it can show live
  values (debug mode, sensors on/off, the reminder days from Configuración). Text changes need a
  code change; in practice whoever changes a behaviour updates the page in the same commit.
- **B. Markdown files rendered by the admin.** Easier for a non-developer to edit, but adds a
  rendering library and can't show live values. Only worth it if the team edits the help
  themselves, which they won't.
- **C. "?" help next to each screen's sections.** Answers where the question comes up, but
  scatters the information and has no place to read a whole flow end to end. Possible later as
  links into /ayuda, not as a replacement.

## The page

Route `/ayuda`, behind login like every other admin page. A new **Ayuda** entry in the nav,
below Configuración. Layout: a sticky index on the left (on phones, a collapsible "Índice" at
the top) and the content on the right. Every section and subsection has a stable `id` so a link
like `/ayuda#cancelar-una-reserva` opens it; the index highlights where you are.

```
Ayuda                                   [estado actual: Modo debug activo — los mensajes no llegan a los huéspedes]
┌ Índice ──────────────┐  ┌──────────────────────────────────────────────┐
│ Cómo funciona        │  │ Cómo funciona                                │
│ Cargar una reserva   │  │ 1. Entra una reserva (a mano, extensión...)  │
│ El check-in del ...  │  │ 2. El huésped recibe el link ...             │
│ Pagos y depósito     │  │ ...                                          │
│ Mensajes automáticos │  │                                              │
│ Lo que NO pasa solo  │  │                                              │
│ Pantallas            │  │                                              │
│ Si algo falla        │  │                                              │
└──────────────────────┘  └──────────────────────────────────────────────┘
```

### Sections

1. **Cómo funciona** — the life of a reservation in numbered steps, from it entering the system
   to the deposit being returned, with a link from each step to its section.
2. **Cargar una reserva** — the four ways one enters: manual form (including "Avisar al huésped
   al guardar" and the payment boxes), the Chrome extension on Booking.com, the extension on the
   two Airbnb pages (messages and reservation page), and Google Calendar events (become direct
   reservations to complete). Also what the iCal sync does (only warns when a channel shows a
   blocked date with no reservation loaded; it never creates one). Overlapping dates warning.
3. **El check-in del huésped** — what the guest sees on their link, step by step (datos y
   documento, reglas, pago si se pide, confirmación with its tabs), what happens after each step,
   when the link stops working (30 days after check-out), when the guest sees the sensors.
4. **Pagos y depósito** — "Pedir pago" / "Pedir depósito" and each channel's default, how a
   guest's uploaded receipt arrives (notification), marking payment/deposit received, "Enviar
   pedido de pago por WhatsApp", returning the deposit, when receipts are deleted.
5. **Mensajes automáticos** — a table: message, channel, when it goes out, conditions, where to
   see it. Covers the initial email (waits 5 minutes, can be aborted on Emails), the WhatsApp
   with the link, the payment reminder, the reservation reminder (10 AM Argentina, N days before
   check-in), the final confirmation email, the cancellation email, staff alerts, guest WhatsApp
   replies forwarded by email. Day counts are read live from Configuración.
6. **Lo que NO pasa solo** — an explicit list, each item verified against the code (e.g.
   payments are never marked received automatically; changing dates or the payment boxes
   doesn't notify the guest; nothing is changed or cancelled on Booking/Airbnb; iCal never
   creates reservations; a reservation isn't marked "Completada" by itself; whatever the
   verification turns up).
7. **Pantallas** — one short subsection per screen in the nav (Reservas, Hoy, Línea de tiempo,
   Huéspedes, Notificaciones, Plantillas, Campañas, Emails, Sensores, Registro de actividad,
   Configuración, and the reservation page): what it's for, what each part means, what its
   buttons do and whether they message the guest.
8. **Si algo falla** — what each warning means and what to do: the WhatsApp warning icon and
   Twilio errors, a failed email, the extension's status badge messages, a calendar mismatch
   notification, the debug banner, sensors switched off. Ends with "si no está acá, avisá a
   Damián".

### Live state

At the top, a small box with what's true right now, from `GET /config` and the settings API the
admin already uses: debug mode (and that messages then don't reach guests), sensors on/off, and
the reminder day counts. If those calls fail, the box is simply hidden; the rest of the page
never depends on them. Wherever the text mentions a configurable value, it shows the live value
when known and a generic wording otherwise.

## Keeping it true

- Every statement is written from the code as it is when the page is built, not from memory or
  older docs. Values that exist in code (channel defaults, the 30-day link expiry, the 5-minute
  wait) are imported from the admin's own modules where one exists, otherwise written once in a
  single constants file referenced by the text.
- `CLAUDE.md` gets a rule: a change to anything the team sees or relies on (a screen, a message,
  a reminder, a default) updates `/ayuda` in the same commit.
- Tests: the page renders with every section reachable by its `id`; the live box shows debug
  mode, sensors and the day counts from mocked API responses and hides itself when they fail; the
  nav links to /ayuda.

## Decided

- Approach A, audience and scope as above (owner, 2026-11-26).

## Left to the builder (my calls, can be changed)

- Content structure as listed; exact wording and which details go in.
- Nav position (below Configuración), the "?"-style icon, admin-web version bump (minor).
- Index highlighting technique (IntersectionObserver or simpler) and the mobile index.
- Whether a section is long enough to split; screenshots are not included (they go stale fast).
- "Avisá a Damián" as the escalation line — the owner may want another name or a role.
