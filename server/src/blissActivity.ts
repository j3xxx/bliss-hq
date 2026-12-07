import type { FastifyInstance } from 'fastify';

import { createAgentState } from './agentState.js';
import type { AgentStateStore } from './agentStateStore.js';
import { assignPaletteIfNeeded } from './paletteAssigner.js';
import { bearerTokenValid } from './wsAuth.js';

const route = '/api/bliss/activity';
const leaseMs = 90_000;
const maxRuns = 64;
const runIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function registerBlissActivity(
  app: FastifyInstance,
  store: AgentStateStore,
  ownerToken: string,
): void {
  const token = process.env['BLISS_ACTIVITY_TOKEN'] ?? '';
  const enabled =
    /^[a-f0-9]{64}$/.test(token) &&
    token !== ownerToken &&
    token !== process.env['BLISS_ACCESS_PASSWORD'];
  const runs = new Map<string, { agentId: number; expiry: ReturnType<typeof setTimeout> }>();

  function retire(runId: string): void {
    const run = runs.get(runId);
    if (!run) return;
    clearTimeout(run.expiry);
    runs.delete(runId);
    store.delete(run.agentId);
  }

  app.post<{ Body: { runId?: unknown; state?: unknown } | null }>(
    route,
    {
      bodyLimit: 256,
      onRequest: async (request, reply) => {
        reply.header('Cache-Control', 'no-store');
        if (!enabled) return reply.code(404).send();
        if (request.headers.origin || !bearerTokenValid(request.headers.authorization, token)) {
          return reply.code(401).send();
        }
        if (request.headers['content-type'] !== 'application/json') {
          return reply.code(415).send();
        }
      },
    },
    async (request, reply) => {
      const body = request.body;
      if (
        !body ||
        Object.keys(body).length !== 2 ||
        typeof body.runId !== 'string' ||
        !runIdPattern.test(body.runId) ||
        (body.state !== 'active' && body.state !== 'ended')
      ) {
        return reply.code(400).send();
      }

      const { runId, state } = body;
      if (state === 'ended') {
        retire(runId);
        return reply.code(204).send();
      }

      const existing = runs.get(runId);
      if (existing) {
        existing.expiry.refresh();
        return reply.code(204).send();
      }
      if (runs.size >= maxRuns) return reply.code(429).send();

      const id = store.nextAgentId.current++;
      const agent = createAgentState({
        id,
        sessionId: runId,
        directoryName: 'Codex',
        projectDir: '',
        jsonlFile: '',
        isExternal: true,
        hooksOnly: true,
        blissActivity: true,
        turnActive: true,
      });
      assignPaletteIfNeeded(agent, store);
      store.set(id, agent);
      store.broadcast({ type: 'agentStatus', id, status: 'active' });
      const expiry = setTimeout(() => retire(runId), leaseMs).unref();
      runs.set(runId, { agentId: id, expiry });
      return reply.code(204).send();
    },
  );

  app.addHook('onClose', async () => {
    for (const runId of runs.keys()) retire(runId);
  });
}
