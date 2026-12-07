import { randomBytes } from 'node:crypto';

import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentStateStore } from '../src/agentStateStore.js';
import { registerBlissActivity } from '../src/blissActivity.js';

describe('BLISS activity authorization', () => {
  let app: ReturnType<typeof Fastify>;
  let store: AgentStateStore;
  const activityToken = randomBytes(32).toString('hex');
  const officePassword = randomBytes(32).toString('hex');
  const ownerToken = randomBytes(32).toString('hex');

  beforeEach(() => {
    app = Fastify();
    store = new AgentStateStore();
  });

  async function post(authorization?: string, origin?: string): Promise<number> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (authorization) headers.authorization = authorization;
    if (origin) headers.origin = origin;
    const response = await app.inject({
      method: 'POST',
      url: '/api/bliss/activity',
      headers,
      payload: { unexpected: 'field' },
    });
    return response.statusCode;
  }

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
  });

  it('requires the dedicated token and rejects browser-origin and malformed reports', async () => {
    vi.stubEnv('BLISS_ACTIVITY_TOKEN', activityToken);
    vi.stubEnv('BLISS_ACCESS_PASSWORD', officePassword);
    registerBlissActivity(app, store, ownerToken);

    expect(await post()).toBe(401);
    expect(await post(`Bearer ${officePassword}`)).toBe(401);
    expect(await post(`Bearer ${ownerToken}`)).toBe(401);
    expect(await post(`Bearer ${activityToken}`, 'https://office.example')).toBe(401);
    expect(await post(`Bearer ${activityToken}`)).toBe(400);
    expect(store.size).toBe(0);
  });

  it('disables reporting when its token is also an office credential', async () => {
    vi.stubEnv('BLISS_ACTIVITY_TOKEN', ownerToken);
    registerBlissActivity(app, store, ownerToken);

    expect(await post(`Bearer ${ownerToken}`)).toBe(404);
    expect(store.size).toBe(0);
  });
});
