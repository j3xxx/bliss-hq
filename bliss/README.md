# Report Codex activity to BLISS HQ

Build the office with `Dockerfile.bliss`. Set `BLISS_ACTIVITY_TOKEN` in the deployed office's secret settings to a dedicated random 32-byte value encoded as 64 lowercase hex characters. Pipe the same secret from your secret manager into the runner's standard input. Use the office's HTTPS origin as `BLISS_OFFICE_URL`.

From a trusted Git workspace with an installed and authenticated Codex CLI, run:

```sh
secret-manager read bliss-activity-token | node /path/to/bliss-hq/bliss/report-activity.mjs 'Describe the structure of this repository.'
```

Replace the secret-manager command with your provider's read command. Each explicit invocation runs Codex in its read-only sandbox. An office character appears when Codex emits `turn.started` and is removed when the process exits. While the turn is running, a heartbeat renews the character's 90-second lease. The lease also clears the character if the runner disconnects.

Reports carry only a random run ID and its active or ended state. Keep the reporting token in the deployment and runner's secret stores. It can publish activity and cannot sign in to the office, change its settings, or start a task. Rotate it on both sides if it is exposed. The office can still be used with the bridge disabled by leaving the reporting token unset.
