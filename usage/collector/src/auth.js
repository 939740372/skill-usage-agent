import { createInterface } from 'node:readline/promises';

import { legacyTokenCredentialKey, sessionCredentialKey } from './credentials.js';

export { sessionCredentialKey };

export class AuthHttpError extends Error {
  constructor(status) {
    super(status === 401 ? 'UMS username or password is incorrect' : `Usage API returned HTTP ${status}`);
    this.status = status;
  }
}

export class LocalSessionExpiredError extends Error {
  constructor(message = 'Usage session expired; run usage-agent login') {
    super(message);
  }
}

function apiUrl(config, path) {
  return `${config.apiBaseUrl.replace(/\/$/, '')}${path}`;
}

async function requestJson(config, path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs || config.loginTimeoutMs || config.requestTimeoutMs || 5000);
  const headers = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  try {
    const response = await fetch(apiUrl(config, path), {
      method: options.method || 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal
    });
    if (!response.ok) throw new AuthHttpError(response.status);
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  } catch (error) {
    if (error instanceof AuthHttpError) throw error;
    if (error.name === 'AbortError') throw new Error('Usage API request timed out');
    if (error instanceof SyntaxError) throw new Error('Usage API returned invalid JSON');
    throw new Error('Usage API request failed', { cause: error });
  } finally {
    clearTimeout(timeout);
  }
}

async function readHidden(prompt) {
  const input = process.stdin;
  const output = process.stdout;
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    throw new Error('usage-agent login requires an interactive terminal; do not pass passwords as command arguments');
  }

  output.write(prompt);
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error = null) => {
      input.removeListener('data', onData);
      input.setRawMode(false);
      input.pause();
      output.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = chunk => {
      for (const character of chunk.toString('utf8')) {
        if (character === '\u0003') {
          finish(new Error('login cancelled'));
          return;
        }
        if (character === '\r' || character === '\n') {
          finish();
          return;
        }
        if (character === '\u007f' || character === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        value += character;
      }
    };
    input.setRawMode(true);
    input.resume();
    input.on('data', onData);
  });
}

export async function promptCredentials() {
  if (!process.stdin.isTTY) {
    throw new Error('usage-agent login requires an interactive terminal; do not pass passwords as command arguments');
  }
  const readline = createInterface({ input: process.stdin, output: process.stdout });
  let username;
  try {
    username = (await readline.question('UMS username: ')).trim();
  } finally {
    readline.close();
  }
  const password = await readHidden('UMS password: ');
  if (!username || !password) throw new Error('username and password are required');
  return { username, password };
}

export async function readSession(credentialStore) {
  const content = await credentialStore.get(sessionCredentialKey);
  if (!content) return null;
  try {
    const session = JSON.parse(content);
    if (!session.sessionToken
      || !session.refreshToken
      || !session.username
      || !Number.isFinite(Date.parse(session.expiresAt))
      || !Number.isFinite(Date.parse(session.refreshExpiresAt))) {
      throw new Error('invalid session');
    }
    return session;
  } catch {
    await credentialStore.delete(sessionCredentialKey);
    return null;
  }
}

function normalizedSession(payload) {
  if (!payload?.sessionToken
    || !payload.refreshToken
    || !payload.username
    || !Number.isFinite(Date.parse(payload.expiresAt))
    || !Number.isFinite(Date.parse(payload.refreshExpiresAt))) {
    throw new Error('Usage API session response is invalid');
  }
  return {
    sessionToken: payload.sessionToken,
    refreshToken: payload.refreshToken,
    tokenType: payload.tokenType || 'Bearer',
    username: payload.username,
    expiresAt: payload.expiresAt,
    refreshExpiresAt: payload.refreshExpiresAt
  };
}

async function storeSession(credentialStore, payload) {
  const session = normalizedSession(payload);
  await credentialStore.set(sessionCredentialKey, JSON.stringify(session));
  await credentialStore.delete(legacyTokenCredentialKey);
  return session;
}

export async function login(config, credentialStore, credentialPrompt = promptCredentials) {
  const credentials = await credentialPrompt();
  const payload = await requestJson(config, '/api/v1/auth/login', {
    method: 'POST',
    body: credentials
  });
  return storeSession(credentialStore, payload);
}

export async function refreshSession(config, credentialStore, session) {
  try {
    const payload = await requestJson(config, '/api/v1/auth/refresh', {
      method: 'POST',
      body: { refreshToken: session.refreshToken }
    });
    return storeSession(credentialStore, payload);
  } catch (error) {
    if (error instanceof AuthHttpError && error.status === 401) {
      // Another short-lived hook process may have rotated the same refresh
      // token first. Reuse the newer credential if it is already in Keychain.
      const latest = await readSession(credentialStore);
      if (latest && latest.refreshToken !== session.refreshToken) return latest;
      await credentialStore.delete(sessionCredentialKey);
      throw new LocalSessionExpiredError('Refresh session is invalid; run usage-agent login');
    }
    throw error;
  }
}

async function ensureFreshSession(config, credentialStore) {
  const session = await readSession(credentialStore);
  if (!session) throw new Error('Not logged in; run usage-agent login');
  if (Date.parse(session.expiresAt) <= Date.now() + 60_000) {
    if (Date.parse(session.refreshExpiresAt) <= Date.now()) {
      await credentialStore.delete(sessionCredentialKey);
      throw new LocalSessionExpiredError('Refresh session expired; run usage-agent login');
    }
    try {
      return await refreshSession(config, credentialStore, session);
    } catch (error) {
      throw error;
    }
  }
  return session;
}

export async function validAccessToken(config, credentialStore) {
  const session = await ensureFreshSession(config, credentialStore);
  return session.sessionToken;
}

export async function status(config, credentialStore) {
  const session = await readSession(credentialStore);
  const configured = { apiBaseUrl: config.apiBaseUrl };
  if (!session) return { configured, authenticated: false, expiresAt: null, username: null };
  let currentSession;
  try {
    currentSession = await ensureFreshSession(config, credentialStore);
  } catch (error) {
    if (error instanceof LocalSessionExpiredError) {
      return { configured, authenticated: false, expiresAt: session.expiresAt, username: session.username };
    }
    throw error;
  }
  try {
    const me = await requestJson(config, '/api/v1/auth/me', { token: currentSession.sessionToken });
    return {
      configured,
      authenticated: true,
      expiresAt: me?.expiresAt || currentSession.expiresAt,
      username: me?.username || currentSession.username,
      authorities: me?.authorities || []
    };
  } catch (error) {
    if (error instanceof AuthHttpError && error.status === 401) {
      await credentialStore.delete(sessionCredentialKey);
      return { configured, authenticated: false, expiresAt: currentSession.expiresAt, username: currentSession.username };
    }
    throw error;
  }
}

export async function logout(config, credentialStore) {
  const session = await readSession(credentialStore);
  try {
    if (session) {
      await requestJson(config, '/api/v1/auth/logout', {
        method: 'POST',
        token: session.sessionToken
      });
    }
  } finally {
    await credentialStore.delete(sessionCredentialKey);
    await credentialStore.delete(legacyTokenCredentialKey);
  }
}
