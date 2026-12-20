'use client';
// One Socket.IO connection per session. The server puts it in the right room from the token;
// the client never names a room or a tenant.
import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_URL, loadSession, onSession } from './api';

let socket: Socket | null = null;
let token: string | null = null;

function connect() {
  const s = loadSession();
  if (!s) { socket?.close(); socket = null; token = null; return null; }
  if (socket && token === s.accessToken) return socket;
  socket?.close();
  token = s.accessToken;
  socket = io(API_URL, { auth: { token: s.accessToken }, transports: ['websocket'], reconnectionDelayMax: 5000 });
  return socket;
}
if (typeof window !== 'undefined') onSession(() => connect());

export function useSocketEvent<T = unknown>(event: string, handler: (data: T) => void) {
  useEffect(() => {
    const s = connect();
    if (!s) return;
    s.on(event, handler);
    return () => { s.off(event, handler); };
  }, [event, handler]);
}

export function socketConnected() { return Boolean(socket?.connected); }
