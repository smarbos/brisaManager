import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HelpPage } from './HelpPage';
import { HELP_SECTIONS } from './helpSections';
import * as configApi from '../api/config';
import * as settingsApi from '../api/settings';
import { Settings } from '../api/settings';

function mockLive({ config = true, settings = true }: { config?: boolean; settings?: boolean } = {}) {
  const getConfig = vi.spyOn(configApi, 'getConfig');
  if (config) getConfig.mockResolvedValue({ debugMode: true, ambientControlEnabled: false, version: '1.0.0' });
  else getConfig.mockRejectedValue(new Error('down'));
  const getSettings = vi.spyOn(settingsApi, 'getSettings');
  if (settings) {
    getSettings.mockResolvedValue({ reservationReminderDaysBefore: 4, depositReminderDaysAfter: 2 } as Settings);
  } else {
    getSettings.mockRejectedValue(new Error('down'));
  }
}

function renderHelp(path = '/ayuda') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <HelpPage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

// The whole help page renders in every test; under a loaded machine that's close to the 5 s default.
describe('HelpPage', { timeout: 15_000 }, () => {
  it('renders every section and subsection under its stable id, each linked from the index', async () => {
    mockLive();
    const { container } = renderHelp();
    await screen.findByText(/modo debug activo/i);

    const index = screen.getByRole('navigation', { name: 'Índice de la ayuda' });
    const ids = HELP_SECTIONS.flatMap((section) => [section.id, ...(section.subsections ?? []).map((sub) => sub.id)]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      const target = container.querySelector(`#${id}`);
      expect(target, id).not.toBeNull();
      expect(target!.querySelector('h2, h3')).not.toBeNull();
      expect(index.querySelector(`a[href="#${id}"]`), id).not.toBeNull();
    }
  });

  it('shows debug mode, the sensors and the reminder days from the live calls', async () => {
    mockLive();
    renderHelp();

    const box = await screen.findByRole('region', { name: 'Estado actual' });
    expect(await within(box).findByText(/modo debug activo/i)).toBeInTheDocument();
    expect(within(box).getByText(/sensores desactivados/i)).toBeInTheDocument();
    expect(await within(box).findByText(/4 días antes del check-in.*2 días después del primer mensaje/i)).toBeInTheDocument();
    // The text uses the live values too.
    expect(screen.getAllByText(/4 días antes del check-in/i).length).toBeGreaterThan(1);
  });

  it('shows what it could load when one call fails', async () => {
    mockLive({ settings: false });
    renderHelp();

    const box = await screen.findByRole('region', { name: 'Estado actual' });
    expect(await within(box).findByText(/modo debug activo/i)).toBeInTheDocument();
    expect(within(box).queryByText(/recordatorio de reserva/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/los días configurados/i).length).toBeGreaterThan(0);
  });

  it('hides the live box when both calls fail, and the rest still renders', async () => {
    mockLive({ config: false, settings: false });
    renderHelp();

    expect(await screen.findByRole('heading', { name: 'Lo que NO pasa solo' })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole('region', { name: 'Estado actual' })).not.toBeInTheDocument();
  });

  it('opens on the section named in the link', async () => {
    mockLive();
    // jsdom has no scrollIntoView; give it one for this test only.
    const original = Element.prototype.scrollIntoView;
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      renderHelp('/ayuda#cancelar-una-reserva');

      await screen.findByText(/modo debug activo/i);
      expect(scrollIntoView).toHaveBeenCalled();
      expect(scrollIntoView.mock.contexts[0]).toHaveProperty('id', 'cancelar-una-reserva');
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});
