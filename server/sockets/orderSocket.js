import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { SESSION_RE, userFromToken } from '../middleware/auth.js';

/*
 * Rooms
 *   staff              - every logged-in waiter/admin
 *   session:<id>       - one customer device (their own orders and bills)
 *
 * Events (server -> client)
 *   order:new          - staff: a customer placed an order
 *   order:updated      - staff + owning customer: status / payment changed
 *   bill:updated       - staff + owning customers: bill created or paid
 */

let io = null;

export function initSocket(httpServer) {
  io = new Server(httpServer, { cors: { origin: env.clientUrls }, serveClient: false });

  io.on('connection', async (socket) => {
    const { token, sessionId } = socket.handshake.auth || {};

    if (token) {
      const user = await userFromToken(token);
      if (user && socket.connected) {
        socket.data.user = { id: user.id, name: user.name, role: user.role };
        socket.join('staff');
        socket.emit('staff:ready', socket.data.user);
        // Staff screens get the full staff version of every order, so they
        // must not also get the trimmed customer copy (it hides the waiter).
        return;
      }
      socket.emit('auth:error');
    }

    if (typeof sessionId === 'string' && SESSION_RE.test(sessionId)) {
      socket.join(`session:${sessionId}`);
    }
  });

  return io;
}

const customerView = (order) => {
  const { customerSessionId, acceptedByUser, ...rest } = order;
  return {
    ...rest,
    history: (rest.history || []).map(({ id, status, createdAt }) => ({ id, status, createdAt })),
  };
};

/** Customer display (counter phone/tablet) - it is logged in as staff. */
export function emitDisplay(event, payload) {
  io?.to('staff').emit(event, payload);
}

export function emitOrderNew(order, extra = {}) {
  io?.to('staff').emit('order:new', { ...order, ...extra });
}

export function emitOrderUpdated(order) {
  if (!io) return;
  io.to('staff').emit('order:updated', order);
  io.to(`session:${order.customerSessionId}`).emit('order:updated', customerView(order));
}

export function emitBillUpdated(bill) {
  if (!io) return;
  const summary = {
    id: bill.id,
    billNumber: bill.billNumber,
    paymentStatus: bill.paymentStatus,
    total: bill.total,
    tableNumber: bill.table?.tableNumber,
    upiClaimRef: bill.upiClaimRef,
    upiClaimedAt: bill.upiClaimedAt,
    paymentMethod: bill.paymentMethod,
    paidOnline: !!bill.paidOnline, // confirmed automatically by Razorpay
  };
  io.to('staff').emit('bill:updated', summary);
  const sessions = new Set((bill.orders || []).map((o) => o.customerSessionId));
  for (const s of sessions) io.to(`session:${s}`).emit('bill:updated', summary);
}
