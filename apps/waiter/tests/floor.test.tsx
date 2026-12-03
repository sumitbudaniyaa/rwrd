import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { App } from '../src/App.js';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Waiter Floor Table Map & Waiter Call Drawer (M10-T02)', () => {
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const tbl1Id = '22222222-2222-2222-2222-222222222222';
  const tbl2Id = '33333333-3333-3333-3333-333333333333';
  const callId = '44444444-4444-4444-4444-444444444444';
  const nowIso = '2026-12-03T11:30:00.000Z';

  beforeEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    cleanup();
  });

  it('seats vacant table and acknowledges/resolves live Waiter Calls', async () => {
    let tablesState = [
      {
        id: tbl1Id,
        restaurantId,
        tableNumber: 'T-01',
        sectionName: 'Main',
        seats: 4,
        isActive: true,
        isReserved: false,
        reservationName: null,
        reservationPartySize: null,
        reservationTime: null,
        reservationNote: null,
        effectiveStatus: 'vacant',
        activeSession: null,
        pendingCallsCount: 0,
        qrToken: 'qr-t1',
        customerUrl: 'http://localhost:3000/r/qr-t1',
      },
      {
        id: tbl2Id,
        restaurantId,
        tableNumber: 'T-02',
        sectionName: 'Terrace',
        seats: 2,
        isActive: true,
        isReserved: false,
        reservationName: null,
        reservationPartySize: null,
        reservationTime: null,
        reservationNote: null,
        effectiveStatus: 'occupied',
        activeSession: {
          id: 'sess-2',
          restaurantId,
          tableId: tbl2Id,
          status: 'open',
          partySize: 2,
          openedBy: 'qr',
          openedAt: nowIso,
          billingRequestedAt: null,
          closedAt: null,
        },
        pendingCallsCount: 1,
        qrToken: 'qr-t2',
        customerUrl: 'http://localhost:3000/r/qr-t2',
      },
    ];
    let callsState = [
      {
        id: callId,
        restaurantId,
        tableId: tbl2Id,
        tableNumber: 'T-02',
        sectionName: 'Terrace',
        tableSessionId: 'sess-2',
        reason: 'water',
        note: 'Need sparkling water',
        status: 'pending',
        acknowledgedByUserId: null,
        acknowledgedAt: null,
        resolvedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/admin/auth/refresh')) {
        return jsonResponse({ accessToken: 'waiter-jwt', expiresInSeconds: 900 });
      }
      if (url.endsWith('/admin/auth/me')) {
        return jsonResponse({
          user: {
            id: 'waiter-1',
            email: null,
            staffCode: 'rohan-w1',
            fullName: 'Rohan Server',
            role: 'waiter',
            restaurantId,
            enabledModules: ['ordering'],
          },
          restaurant: {
            id: restaurantId,
            name: 'Bombay Canteen',
            slug: 'bombay-canteen',
            enabledModules: ['ordering'],
          },
        });
      }
      if (url.includes('/tables/floor')) {
        return jsonResponse({
          tables: tablesState,
          waiterCalls: callsState,
          summary: {
            totalTables: tablesState.length,
            vacantCount: tablesState.filter((t) => t.effectiveStatus === 'vacant').length,
            occupiedCount: tablesState.filter((t) => t.effectiveStatus === 'occupied').length,
            billingCount: tablesState.filter((t) => t.effectiveStatus === 'billing').length,
            reservedCount: 0,
            pendingCallsCount: callsState.filter((c) => c.status === 'pending').length,
          },
        });
      }
      if (url.endsWith(`/tables/${tbl1Id}/seat`)) {
        tablesState = tablesState.map((t) =>
          t.id === tbl1Id
            ? {
                ...t,
                effectiveStatus: 'occupied',
                activeSession: {
                  id: 'sess-1',
                  restaurantId,
                  tableId: tbl1Id,
                  status: 'open',
                  partySize: 4,
                  openedBy: 'staff',
                  openedAt: nowIso,
                  billingRequestedAt: null,
                  closedAt: null,
                },
              }
            : t,
        );
        return jsonResponse({ session: tablesState[0]!.activeSession, created: true }, 201);
      }
      if (url.endsWith(`/waiter-calls/${callId}/respond`)) {
        const parsed = JSON.parse(String(init?.body || '{}')) as { action: string };
        if (parsed.action === 'acknowledge') {
          callsState = callsState.map((c) => ({ ...c, status: 'acknowledged' }));
        } else {
          callsState = [];
        }
        return jsonResponse({
          waiterCall: {
            ...(callsState[0] ?? {
              id: callId,
              restaurantId,
              tableId: tbl2Id,
              tableNumber: 'T-02',
              sectionName: 'Terrace',
              tableSessionId: 'sess-2',
              reason: 'water',
              note: 'Need sparkling water',
              status: 'resolved',
              acknowledgedByUserId: 'waiter-1',
              acknowledgedAt: nowIso,
              resolvedAt: nowIso,
              createdAt: nowIso,
              updatedAt: nowIso,
            }),
          },
        });
      }
      return jsonResponse({}, 404);
    });

    render(<App />);

    await screen.findByText('Table T-01');
    expect(screen.getByTestId('waiter-calls-badge')).toHaveTextContent('1');

    // Seat Table T-01
    fireEvent.click(screen.getByRole('button', { name: /Table T-01/i }));
    const dialog = await screen.findByRole('dialog', { name: /Table T-01 controls/i });
    fireEvent.click(within(dialog).getByRole('button', { name: /Seat Party \(4\)/i }));

    await screen.findByText(/Occupied \(2\)/i);

    // Open Waiter Calls Drawer -> Acknowledge -> Resolve
    fireEvent.click(screen.getByRole('button', { name: /Open Waiter Calls Queue/i }));
    const callDrawer = await screen.findByRole('dialog', { name: /Waiter service calls queue/i });
    expect(within(callDrawer).getByText(/Need sparkling water/i)).toBeInTheDocument();

    fireEvent.click(within(callDrawer).getByRole('button', { name: /Acknowledge/i }));
    await within(callDrawer).findByText('Acknowledged');

    fireEvent.click(within(callDrawer).getByRole('button', { name: /Resolve Call/i }));
    await within(callDrawer).findByText(/All clear on the floor/i);

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining(`/waiter-calls/${callId}/respond`),
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
