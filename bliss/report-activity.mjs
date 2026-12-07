import { randomUUID } from 'node:crypto';
import { closeSync, readFileSync } from 'node:fs';

import { runAgent } from './runtime.mjs';

const task = process.argv[2];
let office;
try {
  office = new URL(process.env.BLISS_OFFICE_URL ?? '');
} catch {
  // Invalid or missing configuration is handled below.
}
if (
  process.argv.length !== 3 ||
  !task?.trim() ||
  office?.protocol !== 'https:' ||
  office.username ||
  office.password ||
  office.pathname !== '/' ||
  office.search ||
  office.hash
) {
  console.error('Provide an HTTPS BLISS_OFFICE_URL origin and one task argument.');
  process.exit(1);
}

// Read the secret before spawning Codex. A pipe keeps it out of argv and the
// runner's initial environment, and Codex receives no copy of the descriptor.
let token = '';
try {
  if (!process.stdin.isTTY) {
    token = readFileSync(0, 'utf8').trim();
    closeSync(0);
  }
} catch {
  // Read failures use the same generic error as invalid tokens.
}
if (!/^[a-f0-9]{64}$/.test(token)) {
  console.error('Supply the BLISS activity token through stdin.');
  process.exit(1);
}

const endpoint = new URL('/api/bliss/activity', office);
const runId = randomUUID();
const cancellation = new AbortController();
process.once('SIGINT', () => cancellation.abort());
process.once('SIGTERM', () => cancellation.abort());

let pending;
let heartbeat;
let warned = false;

async function publish(state) {
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ runId, state }),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (response.status !== 204) {
      await response.body?.cancel();
      throw new Error('Activity rejected');
    }
  } catch {
    if (!warned) console.error('BLISS HQ could not receive Codex activity.');
    warned = true;
    process.exitCode = 1;
  }
}

function refresh() {
  if (pending) return;
  pending = publish('active').finally(() => {
    pending = undefined;
  });
}

try {
  await runAgent({
    task,
    cwd: process.cwd(),
    signal: cancellation.signal,
    onEvent(event) {
      if (event.type !== 'turn.started' || heartbeat) return;
      refresh();
      heartbeat = setInterval(refresh, 30_000).unref();
    },
  });
} catch {
  console.error(cancellation.signal.aborted ? 'Codex run cancelled.' : 'Codex run failed.');
  process.exitCode = 1;
} finally {
  if (heartbeat) {
    clearInterval(heartbeat);
    await pending;
    await publish('ended');
  }
}
