import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { MemoryCredentialStore } from '../src/credentials.js';
import { sessionCredentialKey } from '../src/auth.js';

test('event upload refreshes once after an access-token 401 and retries the event', async () => {
  const temporaryHome = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-usage-client-test-'));
  const previousHome = process.env.SKILL_USAGE_HOME;
  process.env.SKILL_USAGE_HOME = temporaryHome;
  const outbox = await import(`../src/outbox.js?client=${Date.now()}`);
  const client = await import(`../src/client.js?client=${Date.now()}`);
  const credentialStore = new MemoryCredentialStore();
  await credentialStore.set(sessionCredentialKey, JSON.stringify({
    sessionToken: 'old-token',
    refreshToken: 'old-refresh-token',
    tokenType: 'Bearer',
    username: 'alice',
    expiresAt: '2099-08-18T16:00:00Z',
    refreshExpiresAt: '2100-02-14T16:00:00Z'
  }));
  await outbox.enqueue({
    eventId: '33333333-3333-4333-8333-333333333333',
    skillName: 'demo',
    agentHost: 'claude-code'
  });

  const config = {
    apiBaseUrl: 'https://usage.example',
    requestTimeoutMs: 800,
    loginTimeoutMs: 8000
  };
  const previousFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    if (requests.length === 1) return new Response(null, { status: 401 });
    if (requests.length === 2) {
      assert.equal(url, 'https://usage.example/api/v1/auth/refresh');
      assert.deepEqual(JSON.parse(options.body), { refreshToken: 'old-refresh-token' });
      return new Response(JSON.stringify({
        tokenType: 'Bearer',
        sessionToken: 'new-token',
        refreshToken: 'new-refresh-token',
        username: 'alice',
        expiresAt: '2099-09-17T16:00:00Z',
        refreshExpiresAt: '2100-03-16T16:00:00Z'
      }), { status: 200 });
    }
    assert.equal(options.headers.authorization, 'Bearer new-token');
    return new Response(JSON.stringify({ status: 'accepted' }), { status: 200 });
  };

  try {
    assert.deepEqual(
      await client.flush({ config, credentialStore, maxEvents: 1 }),
      { pending: 0, sent: 1, failed: 0 });
    assert.equal(requests.length, 3);
    assert.equal(JSON.parse(await credentialStore.get(sessionCredentialKey)).sessionToken, 'new-token');
  } finally {
    globalThis.fetch = previousFetch;
    await fs.rm(temporaryHome, { recursive: true, force: true });
    if (previousHome === undefined) delete process.env.SKILL_USAGE_HOME;
    else process.env.SKILL_USAGE_HOME = previousHome;
  }
});
