import { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ReservationSource } from '../reservations/types';
import { defaultPaymentRequests } from '../lib/payment-requests';
import { sourceLabel } from '../lib/labels';
import { AGENDA_DAYS } from '../occupancy/TodayPage';
import {
  CHANNEL_SYNC_EVERY_MINUTES,
  DEVICE_OFFLINE_MINUTES,
  EMAIL_WAIT_MINUTES,
  WHATSAPP_WAIT_MINUTES,
  ESCALATION_CONTACT,
  GOOGLE_CALENDAR_PULL_EVERY_MINUTES,
  GUEST_LINK_DAYS_AFTER_CHECKOUT,
  RECEIPTS_DAYS_AFTER_CHECKOUT,
  SIREN_TEST_MAX_MINUTES,
  WHATSAPP_REMINDERS_HOUR,
} from './helpFacts';
import { HELP_SECTIONS } from './helpSections';

// The help for the reservations team. Every statement here was checked against the code when it
// was written: whoever changes something the team sees or relies on updates this file in the
// same commit (see CLAUDE.md).

// What's true right now, when the page could find out. Every field is optional: without it the
// text uses a generic wording instead.
export interface HelpLiveValues {
  reservationReminderDaysBefore?: number;
  paymentReminderDaysAfter?: number;
}

function sectionTitle(id: string): string {
  for (const section of HELP_SECTIONS) {
    if (section.id === id) return section.title;
    const sub = section.subsections?.find((s) => s.id === id);
    if (sub) return sub.title;
  }
  throw new Error(`Unknown help section: ${id}`);
}

// --- Building blocks --------------------------------------------------------------------------

function Section({ id, children }: { id: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-20 rounded-xl bg-surface p-6 shadow-sm">
      <h2 id={`${id}-title`} className="mb-3 font-heading text-2xl font-semibold text-heading">
        {sectionTitle(id)}
      </h2>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}

function Subsection({ id, children }: { id: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-3 flex scroll-mt-20 flex-col gap-3 border-t border-border pt-5">
      <h3 id={`${id}-title`} className="font-heading text-lg font-semibold text-heading">
        {sectionTitle(id)}
      </h3>
      {children}
    </section>
  );
}

function P({ children }: { children: ReactNode }) {
  return <p className="max-w-prose text-[15px] leading-relaxed text-text">{children}</p>;
}

function List({ children }: { children: ReactNode }) {
  return <ul className="flex max-w-prose list-disc flex-col gap-1.5 pl-5 text-[15px] leading-relaxed text-text">{children}</ul>;
}

// Words as they appear on screen: a button, a field, a tab.
function Ui({ children }: { children: ReactNode }) {
  return <span className="rounded bg-bg px-1 font-medium text-heading">{children}</span>;
}

function SeeAlso({ to, children }: { to: string; children: ReactNode }) {
  return (
    <a href={`#${to}`} className="text-accent hover:underline">
      {children}
    </a>
  );
}

function Screen({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="text-accent hover:underline">
      {children}
    </Link>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="max-w-prose rounded-lg border-l-4 border-warning bg-warning-bg px-4 py-3 text-[15px] leading-relaxed text-text">
      {children}
    </p>
  );
}

function days(n: number | undefined, unknown: string): string {
  if (n === undefined) return unknown;
  return `${n} ${n === 1 ? 'día' : 'días'}`;
}

// --- Content -----------------------------------------------------------------------------------

const SOURCES: ReservationSource[] = ['BOOKING', 'AIRBNB', 'DIRECT', 'OTHER'];

function ChannelDefaults() {
  return (
    <List>
      {SOURCES.map((source) => {
        const { askForPayment, askForDeposit } = defaultPaymentRequests(source);
        const asked = askForPayment && askForDeposit ? 'pago y depósito' : askForPayment ? 'solo el pago' : askForDeposit ? 'solo el depósito' : 'nada';
        return (
          <li key={source}>
            {sourceLabel(source)}: se pide {asked}.
          </li>
        );
      })}
    </List>
  );
}

export function HelpContent({ live }: { live: HelpLiveValues }) {
  const reminderBefore = days(live.reservationReminderDaysBefore, 'los días configurados');
  const paymentAfter = days(live.paymentReminderDaysAfter, 'los días configurados');

  return (
    <div className="flex flex-col gap-6">
      <Section id="como-funciona">
        <P>Así sigue una reserva desde que entra hasta que termina:</P>
        <ol className="flex max-w-prose list-decimal flex-col gap-2 pl-5 text-[15px] leading-relaxed text-text">
          <li>
            <strong>Entra la reserva</strong>: la cargás a mano, con la extensión en Booking.com o Airbnb, o aparece
            sola desde Google Calendar. <SeeAlso to="cargar-una-reserva">Cargar una reserva</SeeAlso>.
          </li>
          <li>
            <strong>El huésped recibe su link de check-in</strong>: por email si tiene email (sale a los{' '}
            {EMAIL_WAIT_MINUTES} minutos) y por WhatsApp si tiene teléfono (también a los {WHATSAPP_WAIT_MINUTES}{' '}
            minutos). En Airbnb, además, vos pegás el mensaje con
            el link en el chat. <SeeAlso to="mensajes-automaticos">Mensajes automáticos</SeeAlso>.
          </li>
          <li>
            <strong>El huésped hace el check-in online</strong>: completa sus datos y su documento y acepta las reglas
            de la casa. <SeeAlso to="check-in-del-huesped">El check-in del huésped</SeeAlso>.
          </li>
          <li>
            <strong>Si se le pidió pago o depósito</strong>, transfiere y sube el comprobante. Vos lo revisás y lo
            marcás como recibido. <SeeAlso to="pagos-y-deposito">Pagos y depósito</SeeAlso>.
          </li>
          <li>
            <strong>Cuando completó todo</strong>, la reserva pasa sola de Pendiente a Confirmada y, si tiene email, le
            llega el email de confirmación final.
          </li>
          <li>
            <strong>{reminderBefore} antes del check-in</strong>, si está Confirmada y tiene teléfono, le llega un
            recordatorio por WhatsApp con el link (dirección y cómo llegar).
          </li>
          <li>
            <strong>La estadía</strong>: en <Screen to="/today">Hoy</Screen> y en la{' '}
            <Screen to="/timeline">Línea de tiempo</Screen> ves quién está, quién llega y cuándo se puede limpiar.
          </li>
          <li>
            <strong>Después</strong>: devolvés el depósito por tu cuenta y lo marcás como devuelto. Los comprobantes
            se borran solos. La reserva no pasa a Completada sola: si querés, cambiale el estado vos.
          </li>
        </ol>
      </Section>

      <Section id="cargar-una-reserva">
        <P>Una reserva entra de cuatro formas. Todas terminan en la misma lista de Reservas.</P>

        <Subsection id="reserva-a-mano">
          <P>
            En <Screen to="/">Reservas</Screen>, <Ui>Nueva reserva</Ui>. Hacen falta el nombre, el email o el teléfono
            (alcanza con uno), las fechas y el monto total (mayor a cero).
          </P>
          <List>
            <li>
              <Ui>Avisar al huésped al guardar</Ui> viene tildado. Tildado, al guardar se le manda el email inicial
              con el link (si cargaste email) y el WhatsApp con el link (si cargaste teléfono). Destildado, no se le
              manda ninguno de los dos; sirve para cargar una reserva que el huésped ya conoce. Los recordatorios y
              los emails siguientes salen igual.
            </li>
            <li>
              <Ui>Qué se le pide al huésped</Ui>: <Ui>Pedir pago de la reserva</Ui> y{' '}
              <Ui>Pedir depósito de garantía</Ui>. Se tildan según el canal; podés cambiarlos.{' '}
              <SeeAlso to="pagos-y-deposito">Pagos y depósito</SeeAlso>.
            </li>
            <li>
              Si las fechas se pisan con otra reserva, el formulario lo avisa arriba (
              <Ui>Estas fechas se superponen con otra(s) reserva(s)</Ui>), pero no impide guardar.
            </li>
          </List>
        </Subsection>

        <Subsection id="extension-booking">
          <P>
            Abrí la reserva en la extranet de Booking.com (el link del email de Booking “¡Nueva reserva!”) y tocá{' '}
            <Ui>Enviar a La Brisa</Ui>. Se abre un panel con todo lo que la extensión leyó de la página: revisalo,
            corregí lo que haga falta (un campo vacío dice que no se encontró) y tocá <Ui>Confirmar y enviar</Ui>.{' '}
            <Ui>Cancelar</Ui> no manda nada.
          </P>
          <List>
            <li>
              El panel dice qué va a pasar antes de confirmar. Si es una reserva nueva, trae tildados{' '}
              <Ui>Pedir pago de la reserva</Ui>, <Ui>Pedir depósito de garantía</Ui> y <Ui>Avisar al huésped</Ui>.
              Con <Ui>Avisar al huésped</Ui> tildado, al huésped le llega el email con el link a la dirección que da
              Booking.
            </li>
            <li>
              Si la reserva ya estaba cargada, no se duplica: se actualizan los datos que la extensión encontró, y lo
              que vino vacío queda como estaba (tus correcciones no se pisan). Las casillas no cambian nada en una
              reserva que ya existía.
            </li>
          </List>
        </Subsection>

        <Subsection id="extension-airbnb">
          <P>La extensión funciona en dos páginas de Airbnb:</P>
          <List>
            <li>
              <strong>La conversación con el huésped</strong> (Mensajes): <Ui>Generar link de check-in</Ui>, revisás
              el panel y confirmás. La extensión copia el mensaje con el link: pegalo (Ctrl+V) en el cuadro del chat,
              revisalo y mandalo vos. La extensión no lo manda.
            </li>
            <li>
              <strong>La página de la reserva</strong> (desde Hoy en Airbnb, una reserva): lee el nombre completo, el
              teléfono, las fechas, los huéspedes y el precio. Al confirmar, el mensaje con el link queda copiado por si
              querés mandarlo por el chat.
            </li>
          </List>
          <P>
            Debajo del botón, una etiqueta dice si la reserva ya está cargada (<Ui>✓ Ya cargada en La Brisa</Ui>). En
            ese caso el botón pasa a <Ui>Actualizar datos de la reserva</Ui> y actualiza la misma reserva, aunque la
            cargues desde la otra página de Airbnb (se reconocen por las fechas).
          </P>
          <P>
            En Airbnb no se pide pago ni depósito de entrada (se paga por Airbnb). Si la reserva tiene teléfono, la
            fecha de salida no pasó y <Ui>Avisar al huésped</Ui> está tildado, al crearla le llega también el WhatsApp
            con el link. Airbnb no da el email del huésped, así que no hay email inicial hasta que el huésped lo cargue
            en su check-in.
          </P>
        </Subsection>

        <Subsection id="desde-google-calendar">
          <P>
            Si La Brisa está conectada a Google Calendar (en <Screen to="/settings">Configuración</Screen>), todas las
            reservas aparecen en ese calendario como “[Estado] Nombre (Canal)”, y se actualizan cuando las cargás,
            editás o cancelás acá. Si una no aparece, <Ui>Forzar sync de reservas al calendario</Ui> las vuelve a mandar
            todas.
          </P>
          <P>
            Al revés, cada {GOOGLE_CALENDAR_PULL_EVERY_MINUTES} minutos se traen los cambios hechos en el calendario:
          </P>
          <List>
            <li>
              Un evento nuevo que creaste en Google se convierte en una reserva <strong>Directa, Pendiente</strong>,
              con 1 huésped, monto 0 y sin datos de contacto, con una nota que lo dice. Completala. No se le manda nada
              al huésped, ni siquiera cuando después le cargues el email o el teléfono: el link se lo mandás con los
              botones de la reserva (<SeeAlso to="pantalla-reserva">La página de una reserva</SeeAlso>).
            </li>
            <li>
              En una reserva Directa, cambiar el título o las fechas del evento en Google cambia el nombre y las fechas
              acá. Borrar el evento la cancela acá, <strong>sin avisarle al huésped</strong>.
            </li>
            <li>Los cambios en Google a reservas de Booking.com o Airbnb no se traen: no cambian nada acá.</li>
          </List>
        </Subsection>

        <Subsection id="calendarios-de-los-canales">
          <P>
            Cada {CHANNEL_SYNC_EVERY_MINUTES} minutos se miran los calendarios de Booking.com y Airbnb (las URLs de iCal
            en <Screen to="/settings">Configuración</Screen>). Solo sirven para avisar: si un canal muestra un día
            bloqueado y acá no hay una reserva de ese canal en esas fechas, aparece la notificación{' '}
            <Ui>Calendario sin coincidencia</Ui>. Nunca crean, cambian ni cancelan reservas. También podés correrlo en
            el momento con <Ui>Sincronizar ahora</Ui>.
          </P>
        </Subsection>

        <Subsection id="cambiar-una-reserva">
          <P>
            Entrá a la reserva, cambiá lo que haga falta y guardá. Cada cambio queda en el{' '}
            <Ui>Historial de eventos</Ui> con quién lo hizo. Guardar cambios no le avisa nada al huésped, salvo cuando
            pasás el estado a Cancelada (ver abajo).
          </P>
        </Subsection>

        <Subsection id="cancelar-una-reserva">
          <P>
            Hay tres formas, y las tres hacen lo mismo: el botón <Ui>Cancelar</Ui> de la fila en Reservas, el botón{' '}
            <Ui>Cancelar reserva</Ui> en la reserva (los dos piden tocar dos veces), o cambiar el <Ui>Estado</Ui> a
            Cancelada y guardar. Si la reserva tiene email, al huésped le llega el email de cancelación (a los{' '}
            {EMAIL_WAIT_MINUTES} minutos). No se le manda WhatsApp.
          </P>
          <Note>
            Cancelar acá no cancela nada en Booking.com ni en Airbnb, y una cancelación hecha allá no cancela la reserva
            acá: hacelo en los dos lados.
          </Note>
        </Subsection>

        <Subsection id="late-check-out">
          <P>
            Si acordaste con el huésped que se va más tarde, cargá el día y la hora en{' '}
            <Ui>Late check-out (opcional)</Ui>, en la reserva. Puede ser más tarde el mismo día del check-out o un día
            después, nunca antes. <Ui>Quitar</Ui> lo borra.
          </P>
          <P>
            Se ve en <Screen to="/today">Hoy</Screen> (la salida dice la hora, y la limpieza avisa que no se puede
            empezar antes) y en la <Screen to="/timeline">Línea de tiempo</Screen> (la barra se estira hasta esa hora,
            con el tramo extra rayado). También se agrega a la descripción del evento en Google Calendar, y figura en la
            columna Check-out de <Screen to="/reservations">Reservas</Screen>.
          </P>
          <P>
            Donde el huésped ve su fecha de salida, ve el late check-out: en su página de check-in (al principio y en
            la pantalla final), y en los WhatsApp con el link y el recordatorio de reserva y el email de cancelación
            que salgan después de cargarlo. Cargarlo no le manda ningún mensaje: avisale vos. Si el late check-out es
            otro día, la casa cuenta como ocupada esa noche (el aviso de superposición lo tiene en cuenta) y el
            huésped sigue viendo los sensores hasta ese día.
          </P>
        </Subsection>
      </Section>

      <Section id="check-in-del-huesped">
        <P>
          Cada reserva tiene un link propio para el huésped. Le llega por email o WhatsApp, y lo podés copiar con{' '}
          <Ui>Copiar link de confirmación para el huésped</Ui>, en la reserva. El huésped lo recorre en pasos:
        </P>
        <ol className="flex max-w-prose list-decimal flex-col gap-2 pl-5 text-[15px] leading-relaxed text-text">
          <li>
            <strong>Reserva</strong>: ve las fechas, la cantidad de huéspedes y el total, y completa su nombre, celular,
            email y documento (DNI, o pasaporte con su país). La casilla para recibir promociones por email viene tildada; la puede destildar. Lo que carga
            reemplaza el nombre, el teléfono y el email de la reserva, y queda en el historial.
          </li>
          <li>
            <strong>Reglas</strong>: lee las reglas de la casa (las de Configuración) y las acepta. Se guarda el texto
            exacto que aceptó.
          </li>
          <li>
            <strong>Pago</strong>: solo si se le pide pago o depósito. Ve los montos y los datos bancarios, y puede
            subir uno o más comprobantes, con o sin un mensaje. Se queda en este paso hasta que vos marques recibido
            lo que se le pidió.
          </li>
          <li>
            <strong>Confirmación</strong>: la reserva ya está confirmada. Tiene las pestañas Pago (si se le pidió algo),
            Cómo llegar, La zona y Sensores. Sensores solo aparece si los sensores están activados, y solo durante la
            estadía.
          </li>
        </ol>
        <List>
          <li>Los datos bancarios solo se le muestran si se le pide pago o depósito.</li>
          <li>Si vuelve a mandar el paso 1 después de hacerlo, no cambia nada.</li>
          <li>
            El link deja de funcionar {GUEST_LINK_DAYS_AFTER_CHECKOUT} días después del check-out: el huésped ve
            “Reserva no encontrada”.
          </li>
        </List>
      </Section>

      <Section id="pagos-y-deposito">
        <P>
          Cada reserva dice qué se le pide al huésped: <Ui>Pedir pago de la reserva</Ui> y{' '}
          <Ui>Pedir depósito de garantía</Ui>. Lo que no se pide no aparece en su página ni hace falta para confirmar.
          Al crear la reserva, cada canal empieza así:
        </P>
        <ChannelDefaults />
        <P>
          Cambiar las casillas no le avisa al huésped. Si destildás lo último que faltaba, la reserva se confirma sola.
          Los montos salen de <Ui>Pago de confirmación</Ui> y <Ui>Depósito de garantía</Ui>, en{' '}
          <Screen to="/settings">Configuración</Screen>.
        </P>
        <List>
          <li>
            <strong>Cuando el huésped sube un comprobante</strong> llega una notificación (<Ui>Comprobante subido</Ui>
            , o <Ui>Mensaje del huésped</Ui> si solo escribió). Los comprobantes se ven en la reserva, en{' '}
            <Ui>Comprobantes de pago</Ui>.
          </li>
          <li>
            <strong>Marcarlo como recibido</strong> es siempre tuyo: <Ui>Marcar pago como recibido</Ui> y{' '}
            <Ui>Marcar depósito como recibido</Ui>, en la reserva. Cuando marcás lo último que faltaba, la reserva pasa a Confirmada y sale el email de
            confirmación final.
          </li>
          <li>
            <strong>Pedirle el pago otra vez</strong>: <Ui>Enviar pedido de pago por WhatsApp</Ui> le manda el
            recordatorio de pago a los {WHATSAPP_WAIT_MINUTES} minutos. Una vez enviado, el recordatorio automático ya
            no sale. Solo funciona si
            tiene teléfono, se le pide el pago y todavía no lo marcaste.
          </li>
          <li>
            <strong>Devolver el depósito</strong>: lo transferís vos y después tocás{' '}
            <Ui>Marcar depósito como devuelto</Ui>, que solo lo registra.
          </li>
          <li>
            <strong>Los comprobantes se borran solos</strong> cuando la estadía terminó y el depósito está marcado como
            devuelto, o {RECEIPTS_DAYS_AFTER_CHECKOUT} días después del check-out, lo que pase primero. En la reserva
            queda que existían.
          </li>
        </List>
      </Section>

      <Section id="mensajes-automaticos">
        <P>
          Todo lo que el sistema le manda al huésped o al personal. Los emails al huésped esperan {EMAIL_WAIT_MINUTES}{' '}
          minutos antes de salir: mientras tanto los podés frenar en <Screen to="/emails">Emails</Screen> con{' '}
          <Ui>Abortar</Ui>. Los WhatsApp también esperan {WHATSAPP_WAIT_MINUTES} minutos: los ves en la reserva, en{' '}
          <Ui>WhatsApp programados</Ui>, y los frenás con <Ui>Cancelar envío</Ui>. Mientras uno espera, no se puede
          mandar otro igual a la misma reserva.
        </P>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-border text-xs uppercase tracking-wider text-text-muted">
              <tr>
                <th className="py-2 pr-4 font-semibold">Mensaje</th>
                <th className="py-2 pr-4 font-semibold">Por</th>
                <th className="py-2 pr-4 font-semibold">Cuándo sale</th>
                <th className="py-2 font-semibold">Solo si</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border align-top text-text">
              <tr>
                <td className="py-2 pr-4 font-medium text-heading">Email inicial, con el link</td>
                <td className="py-2 pr-4">Email</td>
                <td className="py-2 pr-4">Al crear la reserva ({EMAIL_WAIT_MINUTES} minutos después)</td>
                <td className="py-2">Tiene email y se eligió avisar al huésped</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-heading">WhatsApp con el link</td>
                <td className="py-2 pr-4">WhatsApp</td>
                <td className="py-2 pr-4">Al crear la reserva ({WHATSAPP_WAIT_MINUTES} minutos después)</td>
                <td className="py-2">Tiene teléfono y se eligió avisar al huésped</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-heading">
                  Recordatorio de pago
                </td>
                <td className="py-2 pr-4">WhatsApp</td>
                <td className="py-2 pr-4">
                  A las {WHATSAPP_REMINDERS_HOUR} (sale {WHATSAPP_WAIT_MINUTES} minutos después), una sola vez, cuando
                  pasaron {paymentAfter} desde el primer mensaje (email o WhatsApp). Si lo cancelás, no se vuelve a
                  programar solo
                </td>
                <td className="py-2">
                  Tiene teléfono, se le pide el pago, no está marcado como recibido, el check-in no pasó y no está
                  cancelada ni completada
                </td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-heading">Recordatorio de reserva</td>
                <td className="py-2 pr-4">WhatsApp</td>
                <td className="py-2 pr-4">
                  A las {WHATSAPP_REMINDERS_HOUR} (sale {WHATSAPP_WAIT_MINUTES} minutos después), {reminderBefore} antes
                  del check-in
                </td>
                <td className="py-2">Está Confirmada ese día y tiene teléfono</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-heading">Email de confirmación final</td>
                <td className="py-2 pr-4">Email</td>
                <td className="py-2 pr-4">Cuando la reserva pasa sola a Confirmada ({EMAIL_WAIT_MINUTES} minutos después)</td>
                <td className="py-2">Tiene email</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-heading">Email de cancelación</td>
                <td className="py-2 pr-4">Email</td>
                <td className="py-2 pr-4">Al cancelar desde el admin ({EMAIL_WAIT_MINUTES} minutos después)</td>
                <td className="py-2">Tiene email</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-heading">Respuestas del huésped</td>
                <td className="py-2 pr-4">Email al personal</td>
                <td className="py-2 pr-4">En el momento</td>
                <td className="py-2">
                  El huésped responde un WhatsApp o un email nuestro. Si respondió un WhatsApp, contestale desde el
                  WhatsApp de La Brisa: responder el email no le llega.
                </td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-heading">Avisos de error</td>
                <td className="py-2 pr-4">Email al personal</td>
                <td className="py-2 pr-4">En el momento</td>
                <td className="py-2">
                  Falló un email a un huésped, la sincronización de canales o la preparación de un email
                </td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium text-heading">Campañas</td>
                <td className="py-2 pr-4">Email</td>
                <td className="py-2 pr-4">Cuando las mandás ({EMAIL_WAIT_MINUTES} minutos después)</td>
                <td className="py-2">Solo a huéspedes que aceptaron recibir promociones</td>
              </tr>
            </tbody>
          </table>
        </div>
        <P>
          Cada mensaje al huésped figura en su reserva, en <Ui>Progreso del onboarding</Ui>, con su estado. Los textos
          de los emails se editan en <Screen to="/settings">Configuración</Screen>; los de WhatsApp no (son plantillas
          aprobadas por WhatsApp).
        </P>
      </Section>

      <Section id="lo-que-no-pasa-solo">
        <P>Para que nadie dé por hecho algo que no pasó:</P>
        <List>
          <li>
            <strong>Ningún pago ni depósito se marca como recibido solo</strong>, aunque el huésped suba el comprobante.
          </li>
          <li>
            <strong>Guardar cambios no le avisa al huésped</strong>: fechas, monto, casillas de pago, late check-out,
            nada. La única excepción es pasar el estado a Cancelada.
          </li>
          <li>
            <strong>Cargar el email o el teléfono después no le manda el link.</strong> Usá{' '}
            <Ui>Reenviar email de confirmación</Ui> o <Ui>Enviar link por WhatsApp</Ui>.
          </li>
          <li>
            <strong>Poner el estado en Confirmada a mano no manda el email de confirmación final.</strong> Si hace
            falta, <Ui>Reenviar email de confirmación final</Ui>.
          </li>
          <li>
            <strong>Nada se cambia ni se cancela en Booking.com o Airbnb</strong>, y lo que cambia allá no se trae
            solo: volvé a pasar la reserva con la extensión, o cambiala acá.
          </li>
          <li>
            <strong>Los calendarios de los canales nunca crean ni cancelan reservas</strong>: solo avisan.
          </li>
          <li>
            <strong>El mensaje de Airbnb no se manda solo</strong>: la extensión lo copia y lo mandás vos.
          </li>
          <li>
            <strong>Una reserva no pasa a Completada sola</strong>, ni siquiera después del check-out.
          </li>
          <li>
            <strong>El depósito no se devuelve solo</strong>: <Ui>Marcar depósito como devuelto</Ui> solo lo registra.
          </li>
          <li>
            <strong>Cancelar no manda WhatsApp</strong>, solo el email (si hay email). Borrar el evento en Google
            Calendar cancela una reserva Directa sin avisar nada.
          </li>
          <li>
            <strong>El recordatorio de reserva no le llega a una reserva Pendiente</strong>, y si se confirma después
            de ese día, ya no sale.
          </li>
          <li>
            <strong>Las notificaciones no mandan email</strong>: solo se ven en{' '}
            <Screen to="/notifications">Notificaciones</Screen> (con el número en el menú).
          </li>
        </List>
      </Section>

      <Section id="pantallas">
        <Subsection id="pantalla-reservas">
          <P>
            Todas las reservas. Por defecto muestra <Ui>Pendientes y Aceptadas</Ui> (Pendientes y Confirmadas); arriba
            podés filtrar por estado y canal, y buscar por nombre. El ícono de alerta en una fila dice qué le falta (pasá el mouse por encima):
          </P>
          <List>
            <li>Falta el email y el teléfono del huésped</li>
            <li>El email de confirmación no se envió</li>
            <li>El link de check-in, o un recordatorio, por WhatsApp no se entregó</li>
            <li>Falta el monto de la reserva</li>
            <li>Las fechas no están verificadas (la extensión no pudo leerlas bien)</li>
          </List>
          <P>
            <Ui>Cancelar</Ui> en una fila es lo mismo que cancelar desde la reserva (
            <SeeAlso to="cancelar-una-reserva">Cancelar una reserva</SeeAlso>).
          </P>
        </Subsection>

        <Subsection id="pantalla-reserva">
          <P>
            Los datos de la reserva para editar, y abajo <Ui>Progreso del onboarding</Ui>: qué mensajes salieron y en
            qué estado, y qué pasos del check-in hizo el huésped. Los botones de esta parte:
          </P>
          <List>
            <li>
              <Ui>Reenviar email de confirmación</Ui> y <Ui>Enviar link por WhatsApp</Ui>: le mandan el link al
              huésped, aunque ya se le haya mandado. Los dos esperan {EMAIL_WAIT_MINUTES} minutos; el WhatsApp se
              cancela ahí mismo, en <Ui>WhatsApp programados</Ui>, y el botón no aparece mientras uno espera.
            </li>
            <li>
              <Ui>Marcar pago como recibido</Ui>, <Ui>Marcar depósito como recibido</Ui>,{' '}
              <Ui>Marcar depósito como devuelto</Ui>: solo registran. Al marcar lo último que faltaba, la reserva se
              confirma y sale el email final.
            </li>
            <li>
              <Ui>Enviar pedido de pago por WhatsApp</Ui>: le manda el recordatorio de pago, a los{' '}
              {WHATSAPP_WAIT_MINUTES} minutos.
            </li>
            <li>
              <Ui>Reenviar email de confirmación final</Ui> (solo con la reserva Confirmada) y{' '}
              <Ui>Reenviar email de cancelación</Ui> (solo Cancelada): le mandan ese email de nuevo.
            </li>
            <li>
              <Ui>Copiar link de confirmación para el huésped</Ui>: no manda nada, solo lo copia.
            </li>
          </List>
          <P>
            Más abajo: los comprobantes que subió, los emails de esta reserva y el <Ui>Historial de eventos</Ui> (todo
            lo que pasó, con quién lo hizo).
          </P>
        </Subsection>

        <Subsection id="pantalla-hoy">
          <P>
            Para tener abierta durante el día: quién está en la casa, el próximo huésped, la ventana para limpiar, y
            todas las llegadas y salidas de los próximos {AGENDA_DAYS} días. Se actualiza sola cada 5 minutos. Un
            “Recambio mismo día” es una salida y una llegada el mismo día. Las reservas canceladas no cuentan.
          </P>
        </Subsection>

        <Subsection id="pantalla-linea-de-tiempo">
          <P>
            Las estadías como barras sobre un calendario de 30, 60 o 90 días. El color dice el estado (Confirmada,
            Pendiente con borde punteado, Completada en gris). Entre una estadía y la siguiente se ven las noches libres;
            ↻ marca un recambio el mismo día. Una barra con borde rojo se superpone con otra reserva. La línea roja es
            “ahora”. Abajo, cuántas noches están ocupadas desde hoy.
          </P>
        </Subsection>

        <Subsection id="pantalla-huespedes">
          <P>
            Cada persona que reservó, armada a partir de sus reservas: sus datos, su documento, sus estadías, si acepta
            promociones y el historial de cambios. Se puede buscar por nombre o por documento.
          </P>
        </Subsection>

        <Subsection id="pantalla-notificaciones">
          <P>
            Los avisos para el personal: <Ui>Calendario sin coincidencia</Ui>, <Ui>Comprobante subido</Ui>,{' '}
            <Ui>Mensaje del huésped</Ui>, <Ui>Alerta ambiental</Ui> y <Ui>Dispositivo sin conexión</Ui>. El número en el
            menú cuenta las no leídas; <Ui>Marcar como leída</Ui> la saca de la cuenta. Un aviso de calendario no se
            repite mientras siga sin leer. <Ui>Dispositivo sin conexión</Ui> se marca solo como leída cuando el
            dispositivo vuelve.
          </P>
        </Subsection>

        <Subsection id="pantalla-plantillas-y-campanas">
          <P>
            En <Screen to="/templates">Plantillas</Screen> se escriben los emails de promociones. En{' '}
            <Screen to="/campaigns">Campañas</Screen> elegís una plantilla y a quién: todos los huéspedes, los que se
            hospedaron en los últimos N meses o los que no. Solo les llega a los que aceptaron recibir promociones; la
            pantalla dice cuántos quedan afuera por eso. Cada email espera {EMAIL_WAIT_MINUTES} minutos y se puede
            abortar en Emails.
          </P>
        </Subsection>

        <Subsection id="pantalla-emails">
          <P>
            Todos los emails que mandó o va a mandar el sistema, con su estado: Programado (con la cuenta regresiva),
            Enviado, Fallido o Abortado.
          </P>
          <List>
            <li>
              <Ui>Abortar</Ui>: frena uno que está esperando.
            </li>
            <li>
              <Ui>Reintentar</Ui>: vuelve a intentar uno que falló, en el momento.
            </li>
            <li>
              <Ui>Reenviar</Ui>: hace una copia nueva, que también espera {EMAIL_WAIT_MINUTES} minutos.
            </li>
          </List>
        </Subsection>

        <Subsection id="pantalla-sensores">
          <P>
            Los dispositivos de la casa: si están en línea y la última lectura de cada sensor. <Ui>Probar sirena</Ui>{' '}
            la hace sonar cuando el dispositivo se reporta, hasta {SIREN_TEST_MAX_MINUTES} minutos después. Si un
            dispositivo pasa {DEVICE_OFFLINE_MINUTES} minutos sin reportarse, llega la notificación{' '}
            <Ui>Dispositivo sin conexión</Ui>. Humo y monóxido siempre avisan; el ruido repetido solo avisa dentro de
            los horarios de <Ui>Alertas de ruido</Ui>, en Configuración.
          </P>
        </Subsection>

        <Subsection id="pantalla-registro">
          <P>
            Todo lo que quedó registrado, en cuatro pestañas: <Ui>Eventos de reservas</Ui>,{' '}
            <Ui>Cambios de huéspedes</Ui>, <Ui>Errores del plugin</Ui> (problemas de la extensión) y{' '}
            <Ui>Alertas ambientales</Ui>. Se puede filtrar por fechas, tipo y huésped.
          </P>
        </Subsection>

        <Subsection id="pantalla-configuracion">
          <P>Tres pestañas. Lo que cambies se aplica desde ese momento:</P>
          <List>
            <li>
              <Ui>Check-in del huésped</Ui>: las reglas de la casa (quien ya las aceptó conserva el texto que aceptó),
              los montos del pago y del depósito, las instrucciones y los datos bancarios.
            </li>
            <li>
              <Ui>Alojamiento</Ui>: la dirección y el link de Google Maps que ve el huésped, los horarios de alertas de
              ruido, las URLs de iCal (<Ui>Sincronizar ahora</Ui>) y Google Calendar (<Ui>Conectar Google Calendar</Ui>
              , <Ui>Sincronizar Google Calendar ahora</Ui>, <Ui>Forzar sync de reservas al calendario</Ui>).
            </li>
            <li>
              <Ui>Mensajes automáticos</Ui>: los textos de los emails, el mensaje que copia la extensión en Airbnb, y
              cuántos días antes o después salen los recordatorios de WhatsApp.
            </li>
          </List>
        </Subsection>
      </Section>

      <Section id="si-algo-falla">
        <List>
          <li>
            <strong>Un WhatsApp dice “No entregado”</strong> (en la reserva, o el ícono de alerta en Reservas): revisá
            que el teléfono esté bien, corregilo y mandalo de nuevo con el botón de la reserva. Si sigue sin llegar,
            contactá al huésped por otro lado. El código de error tiene un link que explica la causa.
          </li>
          <li>
            <strong>Un email falló</strong>: también llega un aviso por email al personal. En{' '}
            <Screen to="/emails">Emails</Screen>, filtrá por Fallidos y tocá <Ui>Reintentar</Ui>. Si la dirección
            estaba mal, corregila en la reserva y usá el botón de reenviar.
          </li>
          <li>
            <strong>La extensión dice “No se pudo verificar el estado en La Brisa”</strong>, seguido del motivo: el
            motivo dice qué hacer (recargar la página, revisar las opciones de la extensión, esperar un minuto). Los
            errores de la extensión también quedan en <Ui>Errores del plugin</Ui>, en el Registro de actividad.
          </li>
          <li>
            <strong>Calendario sin coincidencia</strong>: mirá ese día en el calendario del canal. Si hay una reserva,
            cargala con la extensión; si es un bloqueo tuyo, no hace falta nada. Después marcá la notificación como
            leída.
          </li>
          <li>
            <strong>Configuración dice “Falló la última sincronización”</strong> (canales o Google Calendar) o Google
            Calendar figura como “No conectado”: probá <Ui>Sincronizar ahora</Ui> o <Ui>Conectar Google Calendar</Ui>.
          </li>
          <li>
            <strong>Abajo de todo dice “Modo debug activo”</strong>: los emails y los WhatsApp no les llegan a los
            huéspedes reales, y cualquier reserva ve los sensores. No es normal en el día a día.
          </li>
          <li>
            <strong>Sensores dice “Control ambiental desactivado”</strong>: los dispositivos siguen guardando datos, pero
            no hay alertas ni notificaciones, y los huéspedes no ven los sensores.
          </li>
        </List>
        <Note>
          Si algo no está acá, o sigue fallando después de esto, avisá a {ESCALATION_CONTACT}.
        </Note>
      </Section>
    </div>
  );
}
