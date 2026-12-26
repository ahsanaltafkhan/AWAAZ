'use client';
// One Socket.IO connection per login. The server chooses the room from the token; the browser never
// names a shop or a room.
import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_URL, api, loadSession, onSession } from './api';

type Handler = (data: any) => void;
const handlers = new Map<string, Set<Handler>>();
let socket: Socket | null = null;

function connect() {
  if (socket || !loadSession()) return;
  socket = io(API_URL || window.location.origin, { auth: (cb) => cb({ token: loadSession()?.accessToken }), transports: ['websocket'], reconnectionDelayMax: 5000 });
  socket.onAny((event: string, data: unknown) => handlers.get(event)?.forEach((h) => h(data)));
  // The 15 minute token has expired: any API call renews it, then connect again.
  socket.on('connect_error', (e) => { if (e.message === 'UNAUTHORIZED') void api('/me').then(() => socket?.connect(), () => undefined); });
}
if (typeof window !== 'undefined') onSession((s) => { if (!s) { socket?.close(); socket = null; } });

export function useSocketEvent(event: string, handler: Handler) {
  useEffect(() => {
    connect();
    const set = handlers.get(event) ?? new Set<Handler>();
    handlers.set(event, set.add(handler));
    return () => { set.delete(handler); };
  }, [event, handler]);
}
