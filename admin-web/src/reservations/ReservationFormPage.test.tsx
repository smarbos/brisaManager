import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ReservationFormPage } from './ReservationFormPage';
import * as reservationsApi from '../api/reservations';
import * as outboundEmailsApi from '../api/outbound-emails';
import * as reservationImagesApi from '../api/reservation-images';

describe('ReservationFormPage', () => {
  it('submits a new reservation', async () => {
    const createSpy = vi.spyOn(reservationsApi, 'createReservation').mockResolvedValue({ id: '1' } as never);

    render(
      <MemoryRouter initialEntries={['/reservations/new']}>
        <Routes>
          <Route path="/reservations/new" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/nombre del huésped/i), { target: { value: 'Jane Doe' } });
    fireEvent.change(screen.getByLabelText(/email del huésped/i), { target: { value: 'jane@example.com' } });
    fireEvent.change(screen.getByLabelText(/teléfono del huésped/i), { target: { value: '+5491100000000' } });
    fireEvent.change(screen.getByLabelText(/check-in/i), { target: { value: '2026-01-10' } });
    fireEvent.change(screen.getByLabelText(/^check-out/i), { target: { value: '2026-01-15' } });
    fireEvent.change(screen.getByLabelText(/monto total/i), { target: { value: '100000' } });
    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    await waitFor(() =>
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({ guestEmail: 'jane@example.com', guestPhone: '+5491100000000' }),
      ),
    );
  });

  it('sends an entered document with a new reservation, and none when left empty', async () => {
    const createSpy = vi.spyOn(reservationsApi, 'createReservation').mockResolvedValue({ id: '1' } as never);

    render(
      <MemoryRouter initialEntries={['/reservations/new']}>
        <Routes>
          <Route path="/reservations/new" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/nombre del huésped/i), { target: { value: 'Jane Doe' } });
    fireEvent.change(screen.getByLabelText(/email del huésped/i), { target: { value: 'jane@example.com' } });
    fireEvent.change(screen.getByLabelText(/check-in/i), { target: { value: '2026-01-10' } });
    fireEvent.change(screen.getByLabelText(/^check-out/i), { target: { value: '2026-01-15' } });
    fireEvent.change(screen.getByLabelText(/monto total/i), { target: { value: '100000' } });
    fireEvent.change(screen.getByLabelText(/tipo de documento/i), { target: { value: 'PASAPORTE' } });
    fireEvent.change(screen.getByLabelText(/país emisor/i), { target: { value: 'ES' } });
    fireEvent.change(screen.getByLabelText(/número de documento/i), { target: { value: 'XA123456' } });
    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    await waitFor(() =>
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({ documentType: 'PASAPORTE', documentCountry: 'ES', documentNumber: 'XA123456' }),
      ),
    );
  });

  it('blocks saving with an invalid document and shows the inline error', async () => {
    const createSpy = vi.spyOn(reservationsApi, 'createReservation');

    render(
      <MemoryRouter initialEntries={['/reservations/new']}>
        <Routes>
          <Route path="/reservations/new" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/nombre del huésped/i), { target: { value: 'Jane Doe' } });
    fireEvent.change(screen.getByLabelText(/email del huésped/i), { target: { value: 'jane@example.com' } });
    fireEvent.change(screen.getByLabelText(/check-in/i), { target: { value: '2026-01-10' } });
    fireEvent.change(screen.getByLabelText(/^check-out/i), { target: { value: '2026-01-15' } });
    fireEvent.change(screen.getByLabelText(/monto total/i), { target: { value: '100000' } });
    fireEvent.change(screen.getByLabelText(/número de documento/i), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    expect(await screen.findByText('El DNI debe tener 7 u 8 dígitos.')).toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('shows the decrypted document for editing and the guest\'s marketing consent', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      guestEmail: 'jane@example.com',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
      documentType: 'DNI',
      documentCountry: 'AR',
      documentMasked: 'DNI ···678',
      document: { type: 'DNI', country: 'AR', number: '12345678' },
      guestMarketingConsentAt: null,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    vi.spyOn(outboundEmailsApi, 'listOutboundEmails').mockResolvedValue([]);
    const updateSpy = vi.spyOn(reservationsApi, 'updateReservation').mockResolvedValue({ id: '1' } as never);

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByDisplayValue('12345678')).toBeInTheDocument();
    expect(screen.getByText('DNI 12345678')).toBeInTheDocument();
    expect(screen.getByText('Sin consentimiento')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    await waitFor(() => expect(updateSpy).toHaveBeenCalled());
    const payload = updateSpy.mock.calls[0][1];
    expect(payload).toMatchObject({ documentType: 'DNI', documentNumber: '12345678', documentCountry: null });
    expect(payload).not.toHaveProperty('document');
    expect(payload).not.toHaveProperty('documentMasked');
  });

  it('leaves an unreadable document untouched when staff save without retyping it', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      guestEmail: 'jane@example.com',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
      documentType: 'DNI',
      document: null,
      documentUnreadable: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    vi.spyOn(outboundEmailsApi, 'listOutboundEmails').mockResolvedValue([]);
    const updateSpy = vi.spyOn(reservationsApi, 'updateReservation').mockResolvedValue({ id: '1' } as never);

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findAllByText(/no se pudo leer el documento/i)).not.toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    await waitFor(() => expect(updateSpy).toHaveBeenCalled());
    expect(updateSpy.mock.calls[0][1].documentNumber).toBeUndefined();
  });

  it('shows a placeholder for a receipt deleted by the retention policy, without fetching it', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(outboundEmailsApi, 'listOutboundEmails').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([
      {
        id: 'img-1',
        reservationId: '1',
        originalName: 'comprobante.png',
        mimeType: 'image/png',
        sizeBytes: 123,
        message: null,
        deletedAt: '2026-02-20T00:00:00.000Z',
        createdAt: '2026-01-02T00:00:00.000Z',
      },
    ]);
    const blobSpy = vi.spyOn(reservationImagesApi, 'getReservationImageBlob');

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Comprobante eliminado (política de retención)')).toBeInTheDocument();
    expect(blobSpy).not.toHaveBeenCalled();
  });

  it('accepts a decimal total amount (dollars and cents)', async () => {
    const createSpy = vi.spyOn(reservationsApi, 'createReservation').mockResolvedValue({ id: '1' } as never);

    render(
      <MemoryRouter initialEntries={['/reservations/new']}>
        <Routes>
          <Route path="/reservations/new" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // step="0.01" is what lets the browser's native number-input validation accept cents
    // instead of rejecting anything but a whole number (the bug this test guards against).
    expect(screen.getByLabelText(/monto total/i)).toHaveAttribute('step', '0.01');

    fireEvent.change(screen.getByLabelText(/nombre del huésped/i), { target: { value: 'Jane Doe' } });
    fireEvent.change(screen.getByLabelText(/email del huésped/i), { target: { value: 'jane@example.com' } });
    fireEvent.change(screen.getByLabelText(/teléfono del huésped/i), { target: { value: '+5491100000000' } });
    fireEvent.change(screen.getByLabelText(/check-in/i), { target: { value: '2026-01-10' } });
    fireEvent.change(screen.getByLabelText(/^check-out/i), { target: { value: '2026-01-15' } });
    fireEvent.change(screen.getByLabelText(/monto total/i), { target: { value: '145.80' } });
    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    await waitFor(() =>
      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({ totalAmount: 145.8 })),
    );
  });

  it('blocks saving and shows an inline error for an invalid guest phone', async () => {
    const createSpy = vi.spyOn(reservationsApi, 'createReservation').mockResolvedValue({ id: '1' } as never);

    render(
      <MemoryRouter initialEntries={['/reservations/new']}>
        <Routes>
          <Route path="/reservations/new" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/nombre del huésped/i), { target: { value: 'Jane Doe' } });
    fireEvent.change(screen.getByLabelText(/teléfono del huésped/i), { target: { value: '123' } });
    fireEvent.change(screen.getByLabelText(/check-in/i), { target: { value: '2026-01-10' } });
    fireEvent.change(screen.getByLabelText(/^check-out/i), { target: { value: '2026-01-15' } });
    fireEvent.change(screen.getByLabelText(/monto total/i), { target: { value: '100000' } });
    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/número de teléfono válido/i);
    expect(createSpy).not.toHaveBeenCalled();
  });

  function renderNewReservation() {
    render(
      <MemoryRouter initialEntries={['/reservations/new']}>
        <Routes>
          <Route path="/reservations/new" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText(/nombre del huésped/i), { target: { value: 'Jane Doe' } });
    fireEvent.change(screen.getByLabelText(/check-in/i), { target: { value: '2026-01-10' } });
    fireEvent.change(screen.getByLabelText(/^check-out/i), { target: { value: '2026-01-15' } });
    fireEvent.change(screen.getByLabelText(/monto total/i), { target: { value: '100000' } });
  }

  it('notifies the guest by default when creating a reservation', async () => {
    const createSpy = vi.spyOn(reservationsApi, 'createReservation').mockResolvedValue({ id: '1' } as never);
    renderNewReservation();
    fireEvent.change(screen.getByLabelText(/email del huésped/i), { target: { value: 'jane@example.com' } });

    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    await waitFor(() => expect(createSpy).toHaveBeenLastCalledWith(expect.objectContaining({ notifyGuest: true })));
  });

  it('creates the reservation without notifying the guest when the box is unticked', async () => {
    const createSpy = vi.spyOn(reservationsApi, 'createReservation').mockResolvedValue({ id: '1' } as never);
    renderNewReservation();
    fireEvent.change(screen.getByLabelText(/email del huésped/i), { target: { value: 'jane@example.com' } });

    fireEvent.click(screen.getByRole('checkbox', { name: /avisar al huésped/i }));
    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    await waitFor(() => expect(createSpy).toHaveBeenLastCalledWith(expect.objectContaining({ notifyGuest: false })));
  });

  it('saves with only an email, sending the empty phone as none', async () => {
    const createSpy = vi.spyOn(reservationsApi, 'createReservation').mockResolvedValue({ id: '1' } as never);
    renderNewReservation();

    fireEvent.change(screen.getByLabelText(/email del huésped/i), { target: { value: 'jane@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    await waitFor(() =>
      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({ guestEmail: 'jane@example.com', guestPhone: null })),
    );
  });

  it('saves with only a phone, sending the empty email as none', async () => {
    const createSpy = vi.spyOn(reservationsApi, 'createReservation').mockResolvedValue({ id: '1' } as never);
    renderNewReservation();

    fireEvent.change(screen.getByLabelText(/teléfono del huésped/i), { target: { value: '+5491100000000' } });
    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    await waitFor(() =>
      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({ guestEmail: null, guestPhone: '+5491100000000' })),
    );
  });

  it('asks for an email or a phone when both are empty, without saving', async () => {
    const createSpy = vi.spyOn(reservationsApi, 'createReservation').mockResolvedValue({ id: '1' } as never);
    renderNewReservation();

    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    expect(await screen.findByText('Cargá el email o el teléfono del huésped.')).toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('shows a link back to the reservations list', () => {
    render(
      <MemoryRouter initialEntries={['/reservations/new']}>
        <Routes>
          <Route path="/reservations/new" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: /volver a reservas/i })).toHaveAttribute('href', '/');
  });

  it('marks the 30% payment as received and refreshes the progress list', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    const markSpy = vi.spyOn(reservationsApi, 'markPaymentReceived').mockResolvedValue({
      id: '1',
      confirmationPaymentReceivedAt: '2026-01-01T00:00:00.000Z',
    } as never);

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/id de reserva: 1/i)).toBeInTheDocument();

    const button = await screen.findByRole('button', { name: /marcar pago como recibido/i });
    fireEvent.click(button);

    await waitFor(() => expect(markSpy).toHaveBeenCalledWith('1'));
  });

  it('shows who made a change alongside the event, when known', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([
      {
        id: 'ev-1',
        type: 'FIELD_CHANGED',
        detail: 'Email del huésped: "a@example.com" → "b@example.com"',
        field: 'guestEmail',
        oldValue: 'a@example.com',
        newValue: 'b@example.com',
        actor: 'Huésped',
        createdAt: '2026-01-02T00:00:00.000Z',
      },
      {
        id: 'ev-2',
        type: 'RESERVATION_CREATED',
        detail: 'Creada manualmente por el personal',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ] as never);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/\(Huésped\)/)).toBeInTheDocument();
    // An event with no actor (e.g. a pre-existing event from before this field existed)
    // shows no parenthetical at all, rather than "(null)" or an empty "()".
    expect(screen.getByText(/creada manualmente por el personal/i).textContent).not.toMatch(/\(/);
  });

  it('shows uploaded receipt images and marks payment/deposit received from that section', async () => {
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn().mockReturnValue('blob:fake-url'),
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([
      {
        id: 'img-1',
        reservationId: '1',
        originalName: 'comprobante.png',
        mimeType: 'image/png',
        sizeBytes: 123,
        message: 'es la seña',
        createdAt: '2026-01-02T00:00:00.000Z',
      },
    ]);
    vi.spyOn(reservationImagesApi, 'getReservationImageBlob').mockResolvedValue(new Blob(['x']));
    const markPaymentSpy = vi.spyOn(reservationsApi, 'markPaymentReceived').mockResolvedValue({ id: '1' } as never);
    const markDepositSpy = vi.spyOn(reservationsApi, 'markDepositReceived').mockResolvedValue({ id: '1' } as never);

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/comprobantes de pago/i)).toBeInTheDocument();
    expect(await screen.findByAltText('comprobante.png')).toHaveAttribute('src', 'blob:fake-url');
    expect(screen.getByText('es la seña')).toBeInTheDocument();

    const paymentButtons = screen.getAllByRole('button', { name: /marcar pago como recibido/i });
    fireEvent.click(paymentButtons[0]);
    await waitFor(() => expect(markPaymentSpy).toHaveBeenCalledWith('1'));

    const depositButtons = screen.getAllByRole('button', { name: /marcar depósito como recibido/i });
    fireEvent.click(depositButtons[0]);
    await waitFor(() => expect(markDepositSpy).toHaveBeenCalledWith('1'));
  });

  it('opens a receipt in a lightbox viewer when clicked, and closes it', async () => {
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn().mockReturnValue('blob:fake-url'),
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([
      {
        id: 'img-1',
        reservationId: '1',
        originalName: 'comprobante.png',
        mimeType: 'image/png',
        sizeBytes: 123,
        message: null,
        createdAt: '2026-01-02T00:00:00.000Z',
      },
    ]);
    vi.spyOn(reservationImagesApi, 'getReservationImageBlob').mockResolvedValue(new Blob(['x']));

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const thumbnail = await screen.findByAltText('comprobante.png');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(thumbnail);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('img')).toHaveAttribute('src', 'blob:fake-url');

    fireEvent.click(screen.getByRole('button', { name: /cerrar/i }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not show the receipts section when no images were uploaded', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/id de reserva: 1/i);
    expect(screen.queryByText(/comprobantes de pago/i)).not.toBeInTheDocument();
  });

  it('resends the initial confirmation email and refreshes the record', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      guestEmail: 'jane@example.com',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    const resendSpy = vi
      .spyOn(reservationsApi, 'resendInitialEmail')
      .mockResolvedValue({ sent: true, reservation: {} as never });

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const button = await screen.findByRole('button', { name: /reenviar email de confirmación/i });
    fireEvent.click(button);

    await waitFor(() => expect(resendSpy).toHaveBeenCalledWith('1'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('resends the final confirmation email for a confirmed reservation', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      guestEmail: 'jane@example.com',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'CONFIRMED',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    const resendSpy = vi
      .spyOn(reservationsApi, 'resendFinalEmail')
      .mockResolvedValue({ sent: true, reservation: {} as never });

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const button = await screen.findByRole('button', { name: /reenviar email de confirmación final/i });
    fireEvent.click(button);

    await waitFor(() => expect(resendSpy).toHaveBeenCalledWith('1'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('resends the cancellation email for a cancelled reservation', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      guestEmail: 'jane@example.com',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'CANCELLED',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    const resendSpy = vi
      .spyOn(reservationsApi, 'resendCancellationEmail')
      .mockResolvedValue({ sent: true, reservation: {} as never });

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const button = await screen.findByRole('button', { name: /reenviar email de cancelación/i });
    fireEvent.click(button);

    await waitFor(() => expect(resendSpy).toHaveBeenCalledWith('1'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not show the final/cancellation resend rows for a reservation still pending', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      guestEmail: 'jane@example.com',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByRole('button', { name: /reenviar email de confirmación$/i });
    expect(screen.queryByRole('button', { name: /reenviar email de confirmación final/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /reenviar email de cancelación/i })).not.toBeInTheDocument();
  });

  it('pre-fills the email and phone fields when editing an existing reservation', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      guestEmail: 'jane@example.com',
      guestPhone: '+5491100000000',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByLabelText(/email del huésped/i)).toHaveValue('jane@example.com'));
    expect(screen.getByLabelText(/teléfono del huésped/i)).toHaveValue('+5491100000000');
  });

  it('shows an alert when the resent email fails to deliver', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      guestEmail: 'jane@example.com',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    vi.spyOn(reservationsApi, 'resendInitialEmail').mockResolvedValue({ sent: false, reservation: {} as never });

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const button = await screen.findByRole('button', { name: /reenviar email de confirmación/i });
    fireEvent.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(/el email no se pudo programar/i);
  });

  it('does not show the resend button when the reservation has no guest email', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/la reserva no tiene un email de huésped/i);
    expect(screen.queryByRole('button', { name: /reenviar email de confirmación/i })).not.toBeInTheDocument();
  });

  it('shows an alert when marking the 30% payment received fails', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    vi.spyOn(reservationsApi, 'markPaymentReceived').mockRejectedValue(new Error('network error'));

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const button = await screen.findByRole('button', { name: /marcar pago como recibido/i });
    fireEvent.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(/no se pudo marcar el pago como recibido/i);
  });

  it('shows a warning banner when editing a reservation missing from its channel feed', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'BOOKING',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
      missingFromChannelAt: '2026-01-01T00:00:00.000Z',
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/ya no está en el calendario del canal/i)).toBeInTheDocument();
  });

  it('shows a warning when the entered dates overlap an existing reservation', async () => {
    const overlapSpy = vi.spyOn(reservationsApi, 'checkOverlap').mockResolvedValue([
      { id: '2', guestName: 'Other Guest', checkIn: '2026-01-12', checkOut: '2026-01-16', source: 'AIRBNB' } as never,
    ]);

    render(
      <MemoryRouter initialEntries={['/reservations/new']}>
        <Routes>
          <Route path="/reservations/new" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/check-in/i), { target: { value: '2026-01-10' } });
    fireEvent.change(screen.getByLabelText(/^check-out/i), { target: { value: '2026-01-15' } });

    await waitFor(() => expect(overlapSpy).toHaveBeenCalledWith('2026-01-10', '2026-01-15', undefined));
    expect(await screen.findByText(/other guest/i)).toBeInTheDocument();
  });

  it('cancels the reservation after a second click confirms it, and refreshes the record', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    const cancelSpy = vi.spyOn(reservationsApi, 'cancelReservation').mockResolvedValue({ id: '1' } as never);

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const button = await screen.findByRole('button', { name: /cancelar reserva/i });
    fireEvent.click(button);
    expect(cancelSpy).not.toHaveBeenCalled();

    const confirmButton = await screen.findByRole('button', { name: /¿cancelar\? tocá de nuevo/i });
    fireEvent.click(confirmButton);

    await waitFor(() => expect(cancelSpy).toHaveBeenCalledWith('1'));
  });

  it('does not cancel on a single click — it only arms the confirmation', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    const cancelSpy = vi.spyOn(reservationsApi, 'cancelReservation').mockResolvedValue({ id: '1' } as never);

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const button = await screen.findByRole('button', { name: /cancelar reserva/i });
    fireEvent.click(button);

    expect(cancelSpy).not.toHaveBeenCalled();
  });

  it('does not show a cancel button for a reservation that is already cancelled', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'CANCELLED',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByText(/copiar link de confirmación/i);
    expect(screen.queryByRole('button', { name: /cancelar reserva/i })).not.toBeInTheDocument();
  });
  const reservationWithPhone = {
    id: '1',
    guestName: 'Jane Doe',
    guestPhone: '+5491122334455',
    checkIn: '2026-01-10',
    checkOut: '2026-01-15',
    paxCount: 2,
    source: 'DIRECT',
    totalAmount: 100000,
    currency: 'ARS',
    status: 'PENDING',
    confirmationToken: 'tok-1',
    askForPayment: true,
    askForDeposit: true,
  };

  function renderReservationPage() {
    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it('sends the check-in link over WhatsApp', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue(reservationWithPhone as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    const sendSpy = vi
      .spyOn(reservationsApi, 'sendInitialWhatsapp')
      .mockResolvedValue({ sent: true, reservation: {} as never });

    renderReservationPage();

    fireEvent.click(await screen.findByRole('button', { name: /enviar link por whatsapp/i }));

    await waitFor(() => expect(sendSpy).toHaveBeenCalledWith('1'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows an error when the WhatsApp could not be sent', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue(reservationWithPhone as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    vi.spyOn(reservationsApi, 'sendInitialWhatsapp').mockResolvedValue({ sent: false, reservation: {} as never });

    renderReservationPage();

    fireEvent.click(await screen.findByRole('button', { name: /enviar link por whatsapp/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/el whatsapp no se pudo programar/i);
  });

  it('lists a waiting WhatsApp with its countdown, hides its send button, and cancels it', async () => {
    const sendAt = new Date(Date.now() + 4 * 60 * 1000 + 30 * 1000).toISOString();
    const getSpy = vi
      .spyOn(reservationsApi, 'getReservation')
      .mockResolvedValueOnce({
        ...reservationWithPhone,
        scheduledWhatsappMessages: [
          { id: 'wa-1', kind: 'CHECKIN_LINK', status: 'pending', sendAt },
          { id: 'wa-2', kind: 'DEPOSIT_REMINDER', status: 'pending', sendAt },
        ],
      } as never)
      .mockResolvedValue({ ...reservationWithPhone, scheduledWhatsappMessages: [] } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    const abortSpy = vi.spyOn(reservationsApi, 'abortWhatsappMessage').mockResolvedValue({});

    renderReservationPage();

    const row = await screen.findByTestId('scheduled-whatsapp-wa-1');
    expect(row).toHaveTextContent(/link de check-in/i);
    expect(row).toHaveTextContent(/se envía en 4:(29|30)/i);
    expect(screen.getByTestId('scheduled-whatsapp-wa-2')).toHaveTextContent(/recordatorio de pago/i);
    // A second one can't be queued on top of a waiting one.
    expect(screen.queryByRole('button', { name: /enviar link por whatsapp/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /enviar pedido de pago por whatsapp/i })).not.toBeInTheDocument();

    fireEvent.click(within(row).getByRole('button', { name: /cancelar envío/i }));

    await waitFor(() => expect(abortSpy).toHaveBeenCalledWith('wa-1'));
    await waitFor(() => expect(getSpy).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('button', { name: /enviar link por whatsapp/i })).toBeInTheDocument();
    expect(screen.queryByTestId('scheduled-whatsapp-wa-1')).not.toBeInTheDocument();
  });

  it('hides the WhatsApp button when the reservation has no phone', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      ...reservationWithPhone,
      guestPhone: undefined,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);

    renderReservationPage();

    expect(await screen.findByText(/la reserva no tiene un teléfono de huésped/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /enviar link por whatsapp/i })).not.toBeInTheDocument();
  });

  it("shows this reservation's emails, with the outbox actions", async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      guestEmail: 'jane@example.com',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    const listSpy = vi.spyOn(outboundEmailsApi, 'listOutboundEmails').mockResolvedValue([
      {
        id: 'e1',
        kind: 'INITIAL_CONFIRMATION',
        status: 'SCHEDULED',
        to: 'jane@example.com',
        sentTo: null,
        subject: 'Confirmá tu reserva en La Brisa de Mar del Plata',
        html: '<p>Hola</p>',
        replyTo: null,
        sendAt: new Date(Date.now() + 120_000).toISOString(),
        sentAt: null,
        abortedAt: null,
        attempts: 0,
        lastError: null,
        reservationId: '1',
        resentFromId: null,
        createdAt: new Date().toISOString(),
      },
    ]);

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const row = await screen.findByTestId('outbound-email-e1');
    expect(listSpy).toHaveBeenCalledWith({ reservationId: '1' });
    expect(row).toHaveTextContent(/se envía en/i);
    expect(screen.getByRole('button', { name: /abortar/i })).toBeInTheDocument();
  });

  it('shows a waiting confirmation email as scheduled and hides its resend button, so it is not queued twice', async () => {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({
      id: '1',
      guestName: 'Jane Doe',
      guestEmail: 'jane@example.com',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'DIRECT',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: true,
      askForDeposit: true,
      confirmationEmailSentAt: null,
    } as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    vi.spyOn(outboundEmailsApi, 'listOutboundEmails').mockResolvedValue([
      {
        id: 'e1',
        kind: 'INITIAL_CONFIRMATION',
        status: 'SCHEDULED',
        to: 'jane@example.com',
        sentTo: null,
        subject: 'Confirmá tu reserva en La Brisa de Mar del Plata',
        html: '<p>Hola</p>',
        replyTo: null,
        sendAt: new Date(Date.now() + 120_000).toISOString(),
        sentAt: null,
        abortedAt: null,
        attempts: 0,
        lastError: null,
        reservationId: '1',
        resentFromId: null,
        createdAt: new Date().toISOString(),
      },
    ]);

    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/programado para las \d{2}:\d{2}/i)).toBeInTheDocument();
    expect(screen.queryByText('No enviado')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /reenviar email de confirmación$/i })).not.toBeInTheDocument();
  });

  describe('payment requests', () => {
    const paymentBox = () => screen.getByRole('checkbox', { name: 'Pedir pago de la reserva' });
    const depositBox = () => screen.getByRole('checkbox', { name: 'Pedir depósito de garantía' });
    const channel = () => screen.getByLabelText('Canal');

    it('asks for both by default on direct and Booking.com reservations, and for nothing on Airbnb ones', () => {
      renderNewReservation();

      expect(paymentBox()).toBeChecked();
      expect(depositBox()).toBeChecked();

      fireEvent.change(channel(), { target: { value: 'AIRBNB' } });
      expect(paymentBox()).not.toBeChecked();
      expect(depositBox()).not.toBeChecked();

      fireEvent.change(channel(), { target: { value: 'BOOKING' } });
      expect(paymentBox()).toBeChecked();
      expect(depositBox()).toBeChecked();

      fireEvent.change(channel(), { target: { value: 'AIRBNB' } });
      expect(paymentBox()).not.toBeChecked();
      expect(depositBox()).not.toBeChecked();
    });

    it('keeps a box staff already changed when the channel changes', () => {
      renderNewReservation();
      fireEvent.click(paymentBox());

      fireEvent.change(channel(), { target: { value: 'AIRBNB' } });
      fireEvent.change(channel(), { target: { value: 'BOOKING' } });

      expect(paymentBox()).not.toBeChecked();
      expect(depositBox()).toBeChecked();
    });

    it('sends the choice when creating a reservation', async () => {
      const createSpy = vi.spyOn(reservationsApi, 'createReservation').mockResolvedValue({ id: '1' } as never);
      renderNewReservation();
      fireEvent.change(screen.getByLabelText(/email del huésped/i), { target: { value: 'jane@example.com' } });
      fireEvent.click(paymentBox());

      fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

      await waitFor(() =>
        expect(createSpy).toHaveBeenLastCalledWith(expect.objectContaining({ askForPayment: false, askForDeposit: true })),
      );
    });

    const saved = {
      id: '1',
      guestName: 'Jane Doe',
      guestEmail: 'jane@example.com',
      guestPhone: '+5491122334455',
      checkIn: '2026-01-10',
      checkOut: '2026-01-15',
      paxCount: 2,
      source: 'AIRBNB',
      totalAmount: 100000,
      currency: 'ARS',
      status: 'PENDING',
      confirmationToken: 'tok-1',
      askForPayment: false,
      askForDeposit: false,
    };

    function renderSaved(overrides: object = {}) {
      vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue({ ...saved, ...overrides } as never);
      vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
      vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
      vi.spyOn(outboundEmailsApi, 'listOutboundEmails').mockResolvedValue([]);
      render(
        <MemoryRouter initialEntries={['/reservations/1']}>
          <Routes>
            <Route path="/reservations/:id" element={<ReservationFormPage />} />
            <Route path="/" element={<div>List</div>} />
          </Routes>
        </MemoryRouter>,
      );
    }

    it('turns a payment on for an existing reservation', async () => {
      const updateSpy = vi.spyOn(reservationsApi, 'updateReservation').mockResolvedValue({ id: '1' } as never);
      renderSaved();
      await screen.findByDisplayValue('Jane Doe');
      fireEvent.click(paymentBox());

      fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

      await waitFor(() =>
        expect(updateSpy).toHaveBeenLastCalledWith('1', expect.objectContaining({ askForPayment: true, askForDeposit: false })),
      );
    });

    it('warns that saving as Cancelada emails the guest', async () => {
      renderSaved({ status: 'CONFIRMED' });
      await screen.findByDisplayValue('Jane Doe');
      expect(screen.queryByText(/se le avisa al huésped por email/i)).not.toBeInTheDocument();

      fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'CANCELLED' } });

      expect(screen.getByText(/al guardar se le avisa al huésped por email que la reserva se canceló/i)).toBeInTheDocument();
    });

    it('says nobody is emailed when a guest without email is set to Cancelada', async () => {
      renderSaved({ status: 'CONFIRMED', guestEmail: null });
      await screen.findByDisplayValue('Jane Doe');

      fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'CANCELLED' } });

      expect(screen.getByText(/no tiene email: no se le avisa/i)).toBeInTheDocument();
    });

    it('never changes the boxes of an existing reservation when its channel changes', async () => {
      renderSaved();
      await screen.findByDisplayValue('Jane Doe');

      fireEvent.change(channel(), { target: { value: 'BOOKING' } });

      expect(paymentBox()).not.toBeChecked();
    });

    it('shows what is not asked for, without buttons to mark it as received', async () => {
      renderSaved();

      expect(await screen.findByText('Pago de la reserva: no se pide')).toBeInTheDocument();
      expect(screen.getByText('Depósito: no se pide')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /marcar pago/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /marcar depósito/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /enviar pedido de pago/i })).not.toBeInTheDocument();
    });

    it('sends a payment request over WhatsApp on demand', async () => {
      const requestSpy = vi.spyOn(reservationsApi, 'sendPaymentRequest').mockResolvedValue({ sent: true } as never);
      renderSaved({ askForPayment: true });

      fireEvent.click(await screen.findByRole('button', { name: /enviar pedido de pago/i }));

      await waitFor(() => expect(requestSpy).toHaveBeenCalledWith('1'));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('says so when the payment request could not be sent', async () => {
      vi.spyOn(reservationsApi, 'sendPaymentRequest').mockResolvedValue({ sent: false } as never);
      renderSaved({ askForPayment: true });

      fireEvent.click(await screen.findByRole('button', { name: /enviar pedido de pago/i }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/no se pudo programar/i);
    });

    it.each([
      ['it is already paid', { confirmationPaymentReceivedAt: '2026-01-02T00:00:00.000Z' }],
      ['there is no phone', { guestPhone: null }],
      ['the reservation is cancelled', { status: 'CANCELLED' }],
    ])('offers no payment request when %s', async (_, overrides) => {
      renderSaved({ askForPayment: true, ...overrides });
      await screen.findByText('Progreso del onboarding');

      expect(screen.queryByRole('button', { name: /enviar pedido de pago/i })).not.toBeInTheDocument();
    });
  });
});

describe('ReservationFormPage late check-out', () => {
  const stored = {
    id: '1',
    guestName: 'Jane Doe',
    guestEmail: 'jane@example.com',
    checkIn: '2026-01-10T00:00:00.000Z',
    checkOut: '2026-01-15T00:00:00.000Z',
    paxCount: 2,
    source: 'DIRECT',
    totalAmount: 100000,
    currency: 'ARS',
    status: 'CONFIRMED',
    confirmationToken: 'tok-1',
    askForPayment: false,
    askForDeposit: false,
  };

  function renderEdit(reservation: object) {
    vi.spyOn(reservationsApi, 'getReservation').mockResolvedValue(reservation as never);
    vi.spyOn(reservationsApi, 'listReservationEvents').mockResolvedValue([]);
    vi.spyOn(reservationImagesApi, 'listReservationImages').mockResolvedValue([]);
    vi.spyOn(outboundEmailsApi, 'listOutboundEmails').mockResolvedValue([]);
    render(
      <MemoryRouter initialEntries={['/reservations/1']}>
        <Routes>
          <Route path="/reservations/:id" element={<ReservationFormPage />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it('shows a stored late check-out as the house time and sends it back unchanged', async () => {
    const updateSpy = vi.spyOn(reservationsApi, 'updateReservation').mockResolvedValue({ id: '1' } as never);
    renderEdit({ ...stored, lateCheckOutAt: '2026-01-15T15:30:00.000Z' });

    await waitFor(() => expect(screen.getByLabelText(/late check-out/i)).toHaveValue('2026-01-15T15:30'));
    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    await waitFor(() => expect(updateSpy).toHaveBeenCalled());
    expect(updateSpy.mock.calls[0][1].lateCheckOutAt).toBe('2026-01-15T15:30');
  });

  it('sends an empty value after Quitar, which clears it', async () => {
    const updateSpy = vi.spyOn(reservationsApi, 'updateReservation').mockResolvedValue({ id: '1' } as never);
    renderEdit({ ...stored, lateCheckOutAt: '2026-01-15T15:30:00.000Z' });

    fireEvent.click(await screen.findByRole('button', { name: /quitar/i }));
    expect(screen.getByLabelText(/late check-out/i)).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    await waitFor(() => expect(updateSpy).toHaveBeenCalled());
    expect(updateSpy.mock.calls[0][1].lateCheckOutAt).toBe('');
  });

  it('blocks a late check-out before the check-out day', async () => {
    const updateSpy = vi.spyOn(reservationsApi, 'updateReservation');
    renderEdit(stored);

    await waitFor(() => expect(screen.getByLabelText(/^check-out/i)).toHaveValue('2026-01-15'));
    fireEvent.change(screen.getByLabelText(/late check-out/i), { target: { value: '2026-01-14T15:00' } });
    fireEvent.click(screen.getByRole('button', { name: /guardar/i }));

    expect(await screen.findByText(/no puede ser antes del día de check-out/i)).toBeInTheDocument();
    expect(updateSpy).not.toHaveBeenCalled();
  });
});
