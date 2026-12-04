// The /ayuda page's sections, in page order: the index, the anchors and the headings all come
// from here. helpContent.tsx renders a section for each id.

export interface HelpSubsection {
  id: string;
  title: string;
}

export interface HelpSection {
  id: string;
  title: string;
  subsections?: HelpSubsection[];
}

// The index, in page order. Every id is a stable anchor: /ayuda#cancelar-una-reserva.
export const HELP_SECTIONS: HelpSection[] = [
  { id: 'como-funciona', title: 'Cómo funciona' },
  {
    id: 'cargar-una-reserva',
    title: 'Cargar una reserva',
    subsections: [
      { id: 'reserva-a-mano', title: 'A mano' },
      { id: 'extension-booking', title: 'Con la extensión en Booking.com' },
      { id: 'extension-airbnb', title: 'Con la extensión en Airbnb' },
      { id: 'desde-google-calendar', title: 'Desde Google Calendar' },
      { id: 'calendarios-de-los-canales', title: 'Los calendarios de Booking y Airbnb' },
      { id: 'cambiar-una-reserva', title: 'Cambiar una reserva' },
      { id: 'cancelar-una-reserva', title: 'Cancelar una reserva' },
      { id: 'late-check-out', title: 'Late check-out' },
    ],
  },
  { id: 'check-in-del-huesped', title: 'El check-in del huésped' },
  { id: 'pagos-y-deposito', title: 'Pagos y depósito' },
  { id: 'mensajes-automaticos', title: 'Mensajes automáticos' },
  { id: 'lo-que-no-pasa-solo', title: 'Lo que NO pasa solo' },
  {
    id: 'pantallas',
    title: 'Pantallas',
    subsections: [
      { id: 'pantalla-reservas', title: 'Reservas' },
      { id: 'pantalla-reserva', title: 'La página de una reserva' },
      { id: 'pantalla-hoy', title: 'Hoy' },
      { id: 'pantalla-linea-de-tiempo', title: 'Línea de tiempo' },
      { id: 'pantalla-huespedes', title: 'Huéspedes' },
      { id: 'pantalla-notificaciones', title: 'Notificaciones' },
      { id: 'pantalla-plantillas-y-campanas', title: 'Plantillas y Campañas' },
      { id: 'pantalla-emails', title: 'Emails' },
      { id: 'pantalla-sensores', title: 'Sensores' },
      { id: 'pantalla-registro', title: 'Registro de actividad' },
      { id: 'pantalla-configuracion', title: 'Configuración' },
    ],
  },
  { id: 'si-algo-falla', title: 'Si algo falla' },
];
