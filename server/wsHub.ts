import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { WsMessage } from '../src/types/netscope';

let wss: WebSocketServer | null = null;

export function attachWsHub(server: Server): WebSocketServer {
  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (socket) => {
    const welcome: WsMessage = {
      type: 'engine_status',
      payload: { connected: true, clients: wss?.clients.size ?? 1 },
      timestamp: new Date().toISOString(),
    };
    socket.send(JSON.stringify(welcome));

    socket.on('error', () => {
      // ignore socket errors on disconnect
    });
  });

  return wss;
}

export function broadcastWs(type: WsMessage['type'], payload: unknown): void {
  if (!wss) return;
  const message = JSON.stringify({
    type,
    payload,
    timestamp: new Date().toISOString(),
  } satisfies WsMessage);

  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  }
}

export function getWsClientCount(): number {
  if (!wss) return 0;
  let count = 0;
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) count++;
  }
  return count;
}
