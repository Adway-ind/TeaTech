import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { getSessionId, getToken } from '../utils/session.js';
import { API_ORIGIN } from './config.js';

let socket = null;
let socketKey = null;

/** One shared connection; rebuilt when the staff login changes. */
export function getSocket() {
  const token = getToken();
  const sessionId = getSessionId();
  const key = `${token || ''}|${sessionId}`;
  if (socket && socketKey === key) return socket;
  socket?.disconnect();
  socketKey = key;
  // API_ORIGIN empty = same site (dev proxy)
  socket = io(API_ORIGIN || undefined, { auth: { token, sessionId }, transports: ['websocket', 'polling'] });
  return socket;
}

export function resetSocket() {
  socket?.disconnect();
  socket = null;
  socketKey = null;
}

/** Subscribe to a socket event for the lifetime of a component. */
export function useSocketEvent(event, handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const s = getSocket();
    const fn = (...args) => ref.current(...args);
    s.on(event, fn);
    return () => s.off(event, fn);
  }, [event]);
}

export function useSocketConnected() {
  const [connected, setConnected] = useState(() => getSocket().connected);
  useSocketEvent('connect', () => setConnected(true));
  useSocketEvent('disconnect', () => setConnected(false));
  return connected;
}
