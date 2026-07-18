import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'http';
import type { OrchestratorEvent } from '../orchestrator/react';

interface WSMessage {
  type: string;
  data?: unknown;
}

interface OrchestratorLike {
  onEvent(callback: (event: OrchestratorEvent) => void): void;
}

export class WebSocketHandler {
  private wss: WebSocketServer;
  private clients: Set<WebSocket> = new Set();
  private pingInterval: ReturnType<typeof setInterval>;

  constructor(server: Server) {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (ws) => {
      this.clients.add(ws);
      (ws as any)._isAlive = true;

      ws.on('pong', () => {
        (ws as any)._isAlive = true;
      });

      ws.on('close', () => {
        this.clients.delete(ws);
      });

      ws.on('message', (data) => {
        try {
          JSON.parse(data.toString());
        } catch {
          // ignore invalid messages
        }
      });

      ws.send(JSON.stringify({ type: 'connected', data: { message: 'Connected to assistant' } }));
    });

    this.pingInterval = setInterval(() => {
      for (const client of this.clients) {
        if ((client as any)._isAlive === false) {
          client.terminate();
          this.clients.delete(client);
          continue;
        }
        (client as any)._isAlive = false;
        client.ping();
      }
    }, 30000);
  }

  attachOrchestrator(orchestrator: OrchestratorLike): void {
    orchestrator.onEvent((event: OrchestratorEvent) => {
      this.broadcast({
        type: event.type,
        data: {
          sessionId: event.sessionId,
          state: event.state,
          ...((event.data as Record<string, unknown>) ?? {}),
        },
      });
    });
  }

  broadcast(message: WSMessage): void {
    const payload = JSON.stringify(message);
    for (const client of this.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }

  destroy(): void {
    clearInterval(this.pingInterval);
    for (const client of this.clients) {
      client.terminate();
    }
    this.clients.clear();
    this.wss.close();
  }
}
