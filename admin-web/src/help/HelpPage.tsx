import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { getConfig } from '../api/config';
import { getSettings } from '../api/settings';
import { PageContainer, PageHeader } from '../ui';
import { HelpContent, HelpLiveValues } from './helpContent';
import { HELP_SECTIONS } from './helpSections';

interface LiveState {
  debugMode?: boolean;
  ambientControlEnabled?: boolean;
  reservationReminderDaysBefore?: number;
  paymentReminderDaysAfter?: number;
}

function daysLabel(n: number): string {
  return `${n} ${n === 1 ? 'día' : 'días'}`;
}

// What's true right now, from the same calls the rest of the admin makes. Whatever couldn't be
// loaded is left out; with nothing loaded, the box isn't shown at all.
function LiveStateBox({ state }: { state: LiveState }) {
  const items: { key: string; tone: 'warning' | 'normal'; text: string }[] = [];
  if (state.debugMode !== undefined) {
    items.push(
      state.debugMode
        ? {
            key: 'debug',
            tone: 'warning',
            text: 'Modo debug activo: los emails y WhatsApp no les llegan a los huéspedes reales y los sensores son visibles para cualquier reserva.',
          }
        : { key: 'debug', tone: 'normal', text: 'Los emails y WhatsApp les llegan a los huéspedes (modo debug apagado).' },
    );
  }
  if (state.ambientControlEnabled !== undefined) {
    items.push({
      key: 'sensors',
      tone: 'normal',
      text: state.ambientControlEnabled
        ? 'Sensores activados: avisan y los huéspedes los ven durante su estadía.'
        : 'Sensores desactivados: no avisan y los huéspedes no los ven.',
    });
  }
  if (state.reservationReminderDaysBefore !== undefined && state.paymentReminderDaysAfter !== undefined) {
    items.push({
      key: 'reminders',
      tone: 'normal',
      text: `Recordatorio de reserva: ${daysLabel(state.reservationReminderDaysBefore)} antes del check-in. Recordatorio de pago: ${daysLabel(state.paymentReminderDaysAfter)} después del primer mensaje.`,
    });
  }
  if (items.length === 0) return null;

  return (
    <section aria-label="Estado actual" className="mb-6 rounded-xl border border-border bg-surface p-4">
      <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-text-muted">Ahora mismo</h2>
      <ul className="flex flex-col gap-1.5 text-sm">
        {items.map((item) => (
          <li
            key={item.key}
            className={item.tone === 'warning' ? 'rounded bg-warning-bg px-2 py-1 font-semibold text-warning' : 'text-text'}
          >
            {item.text}
          </li>
        ))}
      </ul>
    </section>
  );
}

function IndexLinks({ activeId, onNavigate }: { activeId: string | null; onNavigate?: () => void }) {
  return (
    <ol className="flex flex-col gap-0.5 text-sm">
      {HELP_SECTIONS.map((section) => (
        <li key={section.id}>
          <a
            href={`#${section.id}`}
            onClick={onNavigate}
            aria-current={activeId === section.id ? 'location' : undefined}
            className={`block rounded-md px-2 py-1 ${
              activeId === section.id ? 'bg-accent font-semibold text-accent-fg' : 'text-text hover:bg-bg hover:text-heading'
            }`}
          >
            {section.title}
          </a>
          {section.subsections && (
            <ol className="mb-1 ml-3 flex flex-col border-l border-border pl-2">
              {section.subsections.map((sub) => (
                <li key={sub.id}>
                  <a
                    href={`#${sub.id}`}
                    onClick={onNavigate}
                    className="block rounded-md px-2 py-0.5 text-[13px] text-text-muted hover:bg-bg hover:text-heading"
                  >
                    {sub.title}
                  </a>
                </li>
              ))}
            </ol>
          )}
        </li>
      ))}
    </ol>
  );
}

// The top-level section currently at the top of the screen, for the index. Without
// IntersectionObserver (old browsers, tests) nothing is highlighted, and that's all.
function useActiveSection(): string | null {
  const [activeId, setActiveId] = useState<string | null>(null);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        const first = HELP_SECTIONS.find((section) => visible.has(section.id));
        if (first) setActiveId(first.id);
      },
      // A section counts once it reaches the top fifth of the screen, until it scrolls past.
      { rootMargin: '0px 0px -80% 0px' },
    );
    for (const section of HELP_SECTIONS) {
      const element = document.getElementById(section.id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, []);
  return activeId;
}

export function HelpPage() {
  const [live, setLive] = useState<LiveState>({});
  const [indexOpen, setIndexOpen] = useState(false);
  const activeId = useActiveSection();
  const { hash } = useLocation();

  useEffect(() => {
    getConfig()
      .then((config) => setLive((s) => ({ ...s, debugMode: config.debugMode, ambientControlEnabled: config.ambientControlEnabled })))
      .catch(() => undefined);
    getSettings()
      .then((settings) =>
        setLive((s) => ({
          ...s,
          reservationReminderDaysBefore: settings.reservationReminderDaysBefore,
          paymentReminderDaysAfter: settings.depositReminderDaysAfter,
        })),
      )
      .catch(() => undefined);
  }, []);

  // A link like /ayuda#cancelar-una-reserva: PageHeader scrolls every new page to the top when it
  // mounts, so the jump to the section has to happen after that (this effect runs after the
  // child's).
  useEffect(() => {
    if (!hash) return;
    document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
  }, [hash]);

  const contentLive: HelpLiveValues = {
    reservationReminderDaysBefore: live.reservationReminderDaysBefore,
    paymentReminderDaysAfter: live.paymentReminderDaysAfter,
  };

  return (
    <PageContainer>
      <PageHeader title="Ayuda" subtitle="Cómo funciona el sistema, qué hace solo y qué no." />
      <LiveStateBox state={live} />

      {/* Phones: a collapsible index at the top. */}
      <nav aria-label="Índice" className="mb-6 rounded-xl bg-surface p-4 shadow-sm lg:hidden">
        <button
          type="button"
          aria-expanded={indexOpen}
          aria-controls="help-index-mobile"
          onClick={() => setIndexOpen((open) => !open)}
          className="flex w-full items-center justify-between text-sm font-semibold text-heading"
        >
          Índice
          <span aria-hidden="true">{indexOpen ? '−' : '+'}</span>
        </button>
        <div id="help-index-mobile" hidden={!indexOpen} className="mt-3">
          <IndexLinks activeId={activeId} onNavigate={() => setIndexOpen(false)} />
        </div>
      </nav>

      <div className="lg:grid lg:grid-cols-[220px_1fr] lg:gap-8">
        <nav aria-label="Índice de la ayuda" className="hidden lg:block">
          <div className="sticky top-6 max-h-[calc(100vh-3rem)] overflow-y-auto">
            <IndexLinks activeId={activeId} />
          </div>
        </nav>
        <HelpContent live={contentLive} />
      </div>
    </PageContainer>
  );
}
