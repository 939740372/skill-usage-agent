#!/usr/bin/env node

import { createInterface } from 'node:readline';
import { readConfig } from './config.js';
import { createCredentialStore } from './credentials.js';
import { login, logout, status } from './auth.js';
import { record, flush } from './client.js';
import { installHost } from './installer.js';

function option(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of createInterface({ input: process.stdin })) chunks.push(chunk);
  const content = chunks.join('').trim();
  if (!content) throw new Error('stdin event is empty');
  return JSON.parse(content);
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const config = await readConfig();

  if (command === 'login') {
    const store = await createCredentialStore();
    await login(config, store);
    console.log('UMS login completed.');
    return;
  }

  if (command === 'status') {
    const store = await createCredentialStore();
    console.log(JSON.stringify(await status(config, store), null, 2));
    return;
  }

  if (command === 'logout') {
    const store = await createCredentialStore();
    await logout(config, store);
    console.log('UMS credentials removed.');
    return;
  }

  if (command === 'install') {
    const host = option(args, '--host');
    if (!host) throw new Error('--host is required');
    const result = await installHost(host);
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === 'record' || command === 'hook') {
    const host = option(args, '--host');
    if (!host || !args.includes('--stdin')) throw new Error('usage-agent record --host <host> --stdin');
    const rawEvent = await readStdin();
    const result = await record(rawEvent, host);
    if (result.ignored) return;
    return;
  }

  if (command === 'flush') {
    console.log(JSON.stringify(await flush(), null, 2));
    return;
  }

  throw new Error('Commands: login, status, logout, install, record, hook, flush');
}

main().catch(error => {
  console.error(`usage-agent: ${error.message}`);
  process.exitCode = 1;
});
