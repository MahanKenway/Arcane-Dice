import { Actor } from '@cloudflare/actors';

export interface McpSessionStoreEnv {}

interface SessionMeta {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  nextEventId: number;
}

interface StoredEvent {
  id: string;
  payload: Record<string, unknown>;
}

const MAX_EVENTS = 100;

export class ArcaneMcpSessionDO extends Actor<McpSessionStoreEnv> {
  private async readMeta(): Promise<SessionMeta | null> {
    return (await this.ctx.storage.get<SessionMeta>('meta')) || null;
  }

  private async readEvents(): Promise<StoredEvent[]> {
    return (await this.ctx.storage.get<StoredEvent[]>('events')) || [];
  }

  protected async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const action = url.pathname.replace(/^\/+/, '') || 'session';

    if (request.method === 'POST' && action === 'session') {
      const body = (await request.json().catch(() => ({}))) as { sessionId?: string };
      const now = new Date().toISOString();
      const existing = await this.readMeta();
      const meta: SessionMeta = existing || {
        id: String(body.sessionId || crypto.randomUUID()),
        createdAt: now,
        lastSeenAt: now,
        nextEventId: 1,
      };
      meta.lastSeenAt = now;
      await this.ctx.storage.put('meta', meta);
      return Response.json(meta);
    }

    const meta = await this.readMeta();
    if (!meta) return Response.json({ error: 'MCP session not found' }, { status: 404 });

    if (request.method === 'GET' && action === 'session') {
      meta.lastSeenAt = new Date().toISOString();
      await this.ctx.storage.put('meta', meta);
      return Response.json(meta);
    }

    if (request.method === 'POST' && action === 'touch') {
      meta.lastSeenAt = new Date().toISOString();
      await this.ctx.storage.put('meta', meta);
      return Response.json(meta);
    }

    if (request.method === 'POST' && action === 'events') {
      const payload = (await request.json()) as Record<string, unknown>;
      const event: StoredEvent = {
        id: `${meta.id}:${meta.nextEventId++}`,
        payload,
      };
      const events = await this.readEvents();
      events.push(event);
      while (events.length > MAX_EVENTS) events.shift();
      meta.lastSeenAt = new Date().toISOString();
      await this.ctx.storage.put('meta', meta);
      await this.ctx.storage.put('events', events);
      return Response.json(event);
    }

    if (request.method === 'GET' && action === 'events') {
      const after = url.searchParams.get('after');
      const cursor = after
        ? Number(after.startsWith(`${meta.id}:`) ? after.slice(meta.id.length + 1) : after)
        : 0;
      const events = await this.readEvents();
      return Response.json({
        events: Number.isFinite(cursor) ? events.filter((event) => Number(event.id.split(':').pop()) > cursor) : events,
      });
    }

    if (request.method === 'DELETE' && action === 'session') {
      await this.ctx.storage.deleteAll();
      return new Response(null, { status: 204 });
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  }
}
