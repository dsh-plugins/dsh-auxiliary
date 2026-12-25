import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import { Context } from '@deepseek-ai/cordis';

const require = createRequire(import.meta.url);
const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('client injects image-generation toggle only and preserves official model fields', async (t) => {
  const dom = new JSDOM(
    `<body><li><span>Test</span><div><div><input aria-label="Model ID test" value="old"></div><div><input aria-label="Context window test" value="4096"></div></div></body>`,
    { runScripts: 'outside-only', pretendToBeVisual: true },
  );
  t.after(() => dom.window.close());
  const { window } = dom;
  let declaration;
  let row = 'old';
  let disposed = false;
  const cleanups = [];
  const writes = [];
  const NativeObserver = window.MutationObserver;
  window.MutationObserver = class extends NativeObserver {
    disconnect() {
      disposed = true;
      return super.disconnect();
    }
  };
  const wake = () => {
    const marker = window.document.createElement('span');
    window.document.body.appendChild(marker);
    marker.remove();
  };
  window.fetch ??= async () => { throw new Error('unexpected fetch in test'); };
  window.__ModuleLoader__ = { load: (value) => { declaration = value; } };
  window.eval(source);
  const mod = declaration.factory((id) =>
    id === '@deepseek-ai/dsh-client-ui-primitives' ? { Menu: () => null } : require(id),
  );
  const value = {
    providers: {
      test: {
        models: [{ id: row, input: ['text', 'image'], imageGeneration: true, reasoningEfforts: { low: 'low' }, reasoning: 'low' }],
      },
    },
  };
  const api = {
    llm: {
      providers: async () => ({
        result: { ok: true, value: { providers: [{ provider: 'test', displayName: 'Test', settingsNs: 'llm-pi-ai' }] } },
      }),
    },
    settings: {
      describe: async () => ({
        result: { ok: true, value: { writable: true, namespaces: [{ ns: 'llm-pi-ai', revision: 0, user: value, value, base: {} }] } },
      }),
      update: async (args) => {
        writes.push(args);
        return { result: { ok: true, value: { ns: 'llm-pi-ai', revision: 1, user: value, value } } };
      },
    },
  };
  mod.apply({
    effect: (fn) => cleanups.push(fn()),
    locale: { register: () => () => {}, bind: () => (key) => key },
    get: () => ({ api }),
  });
  for (let i = 0; i < 100 && !window.document.querySelector('[data-dsh-aux-capabilities]'); i++) await delay(10);
  assert(window.document.querySelector('[data-dsh-aux-capabilities]'), 'catalog augmentation is mounted');
  assert.equal(window.document.querySelectorAll('[data-dsh-aux-image-input]').length, 0);
  assert.equal(window.document.querySelectorAll('[data-dsh-aux-thinking-levels]').length, 0);
  assert(window.document.querySelector('[data-dsh-aux-image-gen]'), 'image generation stays available');

  const input = window.document.querySelector('[aria-label="Model ID test"]');
  input.value = 'renamed';
  window.document.querySelector('[data-dsh-aux-capabilities]').remove();
  wake();
  await delay(30);
  value.providers.test.models[0].id = 'renamed';
  wake();
  await delay(300);
  window.document.querySelector('li').remove();
  wake();
  for (let i = 0; i < 60 && writes.length < 1; i++) await delay(50);
  await delay(100);
  assert.equal(writes.length, 1);
  const model = writes[0].patch.providers.test.models[0];
  assert.deepEqual(model.input, ['text', 'image']);
  assert.deepEqual(model.reasoningEfforts, { low: 'low' });
  assert.equal(model.imageGeneration, true);
  for (const off of cleanups.reverse()) off?.();
  assert(disposed);
  assert.equal(window.document.querySelectorAll('[data-dsh-aux-capabilities]').length, 0);
  wake();
  await delay(30);
  const count = writes.length;
  await delay(200);
  assert.equal(writes.length, count, 'unload prevents later writes');
});

test('activates cleanly on Cordis 4 DSH 0.4.0-alpha.1 without connection.api via async remote.* services', async (t) => {
  const dom = new JSDOM(
    `<body><li><span>Test</span><div><div><input aria-label="Model ID test" value="old"></div><div><input aria-label="Context window test" value="4096"></div></div></body>`,
    { runScripts: 'outside-only', pretendToBeVisual: true },
  );
  t.after(() => dom.window.close());
  const { window } = dom;
  let declaration;
  const writes = [];
  const wake = () => {
    const marker = window.document.createElement('span');
    window.document.body.appendChild(marker);
    marker.remove();
  };
  window.fetch ??= async () => { throw new Error('unexpected fetch in test'); };
  window.__ModuleLoader__ = { load: (value) => { declaration = value; } };
  window.eval(source);
  const mod = declaration.factory((id) =>
    id === '@deepseek-ai/dsh-client-ui-primitives' ? { Menu: () => null } : require(id),
  );

  const root = new Context();
  root.provide('locale', { register: () => () => {}, bind: () => (key) => key });
  root.provide('slots', { inject: () => () => {}, register: () => () => {} });
  root.provide('connection', {});

  const fiber = root.plugin(mod);
  t.after(() => fiber?.dispose());

  await delay(15);
  const value = { providers: { test: { models: [{ id: 'old', imageGeneration: true }] } } };
  root.provide('remote.llm', {
    listProviders: async () => ({ ok: true, value: [{ id: 'test', name: 'Test' }] }),
    listConfigurableProviders: async () => ({ ok: true, value: [{ provider: 'test', displayName: 'Test', settingsNs: 'llm-pi-ai' }] }),
  });
  root.provide('remote.settings', {
    describe: async () => ({ ok: true, value: { writable: true, hasDocument: false, namespaces: [{ ns: 'llm-pi-ai', revision: 7, user: value, value, base: {} }] } }),
    update: async (ns, patch, expectedRevision) => {
      writes.push({ ns, patch, expectedRevision });
      return { ok: true, value: { ns, revision: 8, user: value, value } };
    },
  });

  for (let i = 0; i < 100 && !window.document.querySelector('[data-dsh-aux-capabilities]'); i++) await delay(10);
  assert(window.document.querySelector('[data-dsh-aux-capabilities]'), 'catalog augmentation mounts after remote.* connects');
  assert.equal(window.document.querySelectorAll('[data-dsh-aux-image-input]').length, 0);
  assert.equal(window.document.querySelectorAll('[data-dsh-aux-thinking-levels]').length, 0);

  const input = window.document.querySelector('[aria-label="Model ID test"]');
  input.value = 'renamed';
  window.document.querySelector('[data-dsh-aux-capabilities]').remove();
  wake();
  await delay(30);
  value.providers.test.models[0].id = 'renamed';
  wake();
  await delay(300);
  window.document.querySelector('li').remove();
  wake();
  for (let i = 0; i < 60 && writes.length < 1; i++) await delay(50);

  assert.equal(writes.length, 1);
  assert.equal(writes[0].ns, 'llm-pi-ai');
  assert.equal(writes[0].expectedRevision, 7);
  assert.equal(writes[0].patch.providers.test.models[0].id, 'renamed');
  assert.equal(writes[0].patch.providers.test.models[0].imageGeneration, true);
  await fiber.dispose();
});
