// BLISS: opt-in local execution adapter. No automatic execution or credentials.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
export function runAgent({ task, cwd, signal, onEvent = () => {} }) {
  if (typeof task !== 'string' || !task.trim() || !cwd) throw new Error('Task and workspace required');
  if (signal?.aborted) throw new Error('Cancelled');
  return new Promise((resolve, reject) => {
    const child = spawn('codex', ['exec', '--json', '--sandbox', 'read-only', '--', task], {
      cwd, shell: false, signal, stdio: ['ignore', 'pipe', 'pipe']
    });
    let completed = false;
    const lines = createInterface({ input: child.stdout });
    lines.on('line', line => {
      let event;
      try { event = JSON.parse(line); } catch { return; }
      if (event.type === 'turn.completed') completed = true;
      onEvent(event);
    });
    child.stderr.resume();
    child.once('error', reject);
    child.once('close', code => {
      if (code === 0 && completed) resolve({ status: 'completed' });
      else reject(new Error('Agent did not complete (exit ' + code + ')'));
    });
  });
}
