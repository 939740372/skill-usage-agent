import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AuthHttpError,
  login,
  logout,
  sessionCredentialKey,
  status,
  validAccessToken
} from '../src/auth.js';
import { MemoryCredentialStore } from '../src/credentials.js';

const config = {
  apiBaseUrl: 'https://usage.example',
  requestTimeoutMs: 800,
  loginTimeoutMs: 8000
};

test('login sends credentials to the Spring Boot endpoint and stores only the session', async () => {
  const store = new MemoryCredentialStore();
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://usage.example/api/v1/auth/login');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['content-type'], 'application/json');
    assert.deepEqual(JSON.parse(options.body), { username: 'alice', password: 'secret' });
    return new Response(JSON.stringify({
      tokenType: 'Bearer',
      sessionToken: 'local-token',
      refreshToken: 'refresh-token',
      username: 'alice',
      expiresAt: '2026-09-17T16:00:00Z',
      refreshExpiresAt: '2027-02-14T16:00:00Z'
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    await login(config, store, async () => ({ username: 'alice', password: 'secret' }));
    const stored = await store.get(sessionCredentialKey);
    assert.deepEqual(JSON.parse(stored), {
      sessionToken: 'local-token',
      refreshToken: 'refresh-token',
      tokenType: 'Bearer',
      username: 'alice',
      expiresAt: '2026-09-17T16:00:00Z',
      refreshExpiresAt: '2027-02-14T16:00:00Z'
    });
    assert.doesNotMatch(stored, /secret/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('status validates the server-side session and reports the current user', async () => {
  const store = new MemoryCredentialStore();
  await store.set(sessionCredentialKey, JSON.stringify({
    sessionToken: 'local-token',
    refreshToken: 'refresh-token',
    tokenType: 'Bearer',
    username: 'alice',
    expiresAt: '2099-08-18T16:00:00Z',
    refreshExpiresAt: '2100-02-14T16:00:00Z'
  }));
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://usage.example/api/v1/auth/me');
    assert.equal(options.headers.authorization, 'Bearer local-token');
    return new Response(JSON.stringify({
      username: 'alice',
      displayName: 'Alice',
      expiresAt: '2099-08-18T16:00:00Z',
      authorities: []
    }), { status: 200 });
  };
  try {
    assert.deepEqual(await status(config, store), {
      configured: { apiBaseUrl: 'https://usage.example' },
      authenticated: true,
      expiresAt: '2099-08-18T16:00:00Z',
      username: 'alice',
      authorities: []
    });
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('logout revokes the remote session and clears the local credential', async () => {
  const store = new MemoryCredentialStore();
  await store.set(sessionCredentialKey, JSON.stringify({
    sessionToken: 'local-token',
    refreshToken: 'refresh-token',
    tokenType: 'Bearer',
    username: 'alice',
    expiresAt: '2099-08-18T16:00:00Z',
    refreshExpiresAt: '2100-02-14T16:00:00Z'
  }));
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://usage.example/api/v1/auth/logout');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.authorization, 'Bearer local-token');
    return new Response(null, { status: 204 });
  };
  try {
    await logout(config, store);
    assert.equal(await store.get(sessionCredentialKey), null);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('access token is rotated through the refresh endpoint before event requests', async () => {
  const store = new MemoryCredentialStore();
  await store.set(sessionCredentialKey, JSON.stringify({
    sessionToken: 'expired-token',
    refreshToken: 'old-refresh-token',
    tokenType: 'Bearer',
    username: 'alice',
    expiresAt: '2000-01-01T00:00:00Z',
    refreshExpiresAt: '2099-08-18T16:00:00Z'
  }));
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://usage.example/api/v1/auth/refresh');
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(options.body), { refreshToken: 'old-refresh-token' });
    return new Response(JSON.stringify({
      tokenType: 'Bearer',
      sessionToken: 'new-token',
      refreshToken: 'new-refresh-token',
      username: 'alice',
      expiresAt: '2099-09-17T16:00:00Z',
      refreshExpiresAt: '2100-03-16T16:00:00Z'
    }), { status: 200 });
  };
  try {
    assert.equal(await validAccessToken(config, store), 'new-token');
    assert.equal(JSON.parse(await store.get(sessionCredentialKey)).refreshToken, 'new-refresh-token');
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('expired access and refresh sessions require a new login', async () => {
  const store = new MemoryCredentialStore();
  await store.set(sessionCredentialKey, JSON.stringify({
    sessionToken: 'expired-token',
    refreshToken: 'expired-refresh-token',
    tokenType: 'Bearer',
    username: 'alice',
    expiresAt: '2000-01-01T00:00:00Z',
    refreshExpiresAt: '2000-01-01T00:00:00Z'
  }));

  await assert.rejects(
    () => validAccessToken(config, store),
    /Refresh session expired/);
});

test('status clears a server-revoked session after a 401', async () => {
  const store = new MemoryCredentialStore();
  await store.set(sessionCredentialKey, JSON.stringify({
    sessionToken: 'revoked-token',
    refreshToken: 'refresh-token',
    tokenType: 'Bearer',
    username: 'alice',
    expiresAt: '2099-08-18T16:00:00Z',
    refreshExpiresAt: '2100-02-14T16:00:00Z'
  }));
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 401 });
  try {
    const result = await status(config, store);
    assert.equal(result.authenticated, false);
    assert.equal(await store.get(sessionCredentialKey), null);
  } finally {
    globalThis.fetch = previousFetch;
  }
  void AuthHttpError;
});
