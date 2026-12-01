'use client';
import { io } from 'socket.io-client';
import { getToken, SOCKET_PATH, SOCKET_URL } from './api';

/** Creates a socket and keeps an estimate of the server clock offset. */
export function createSocket() {
  const socket = io(SOCKET_URL, {
    path: SOCKET_PATH,
    transports: ['websocket', 'polling'],
    auth: (cb) => cb({ token: getToken() }),
    reconnectionDelay: 500,
    reconnectionDelayMax: 3000,
  });
  socket.clockOffset = 0;
  const sync = () => {
    const t0 = Date.now();
    socket.emit('time:sync', {}, (r) => {
      const t1 = Date.now();
      if (r?.serverNow) socket.clockOffset = r.serverNow - (t0 + t1) / 2;
    });
  };
  socket.on('connect', sync);
  return socket;
}

export const emitAck = (socket, event, payload = {}, timeoutMs = 8000) =>
  new Promise((resolve) => {
    socket.timeout(timeoutMs).emit(event, payload, (err, res) => {
      resolve(err ? { error: 'Server javob bermadi' } : res);
    });
  });

/** Milliseconds remaining until a server timestamp, corrected for clock skew. */
export const msUntil = (socket, serverTs) => serverTs - (Date.now() + (socket?.clockOffset || 0));
