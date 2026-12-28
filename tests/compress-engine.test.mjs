import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import { ConfigStore } from '@dsh-plugin/dsh-config-api/host';
import { installCompressionEngine } from '../lib/compress-engine.js';
import { Config, resolvePluginConfig } from '../lib/config.js';
import { registerConfig, runtimeConfig } from '../lib/config-template.js';

function makeResolved(overrides = {}) {
  return resolvePluginConfig(Config({
    engine: {
      enabled: true,
      thresholdRatio: 0.8,
      headroomTokens: 65536,
      retainTail: false,
      retainRatio: 0.16,
      quoteRatio: 0.16,
      quoteTokens: 32768,
      maxTokens: 8192,
      maxPressureFailures: 3,
      maxOverflowRetries: 1,
      auto: true,
      ...overrides,
    },
  }));
}

test('installCompressionEngine forwards headroomTokens, syncs live before agent/pre-step, and accepts 0', async (t) => {
  const root = new Context();
  let current = makeResolved({ headroomTokens: 65536 });
  let totalTokens = 69612;

  const session = {
    id: 'session-1',
    seq: 1,
    surface: { nodes: [0] },
    eventAt: () => ({ seq: 0, type: 'user/message', data: {} }),
    requestHeader: () => ({ config: { provider: 'prev', model: 'prev-model' } }),
  };
  const agent = {
    session,
    options: { provider: 'prev', model: 'prev-model' },
  };

  root.provide('llm', {
    resolveModelInfo: async () => ({ context: { contextWindow: 128000 } }),
  });
  root.provide('tokenMeter', {
    measure: () => ({
      logRevision: 1,
      baseline: { kind: 'estimated', tokens: totalTokens },
      surfaceDeltaTokens: 0,
      totalTokens,
      surfaceTokens: totalTokens,
      nodes: [{ seq: 0, tokens: totalTokens, heuristicTokens: totalTokens }],
    }),
  });
  root.provide('sessions', { flush: async () => {} });
  root.provide('sessionProjections', {
    register: async () => ({ stateOf: () => null }),
  });

  const handle = installCompressionEngine(root, () => current);
  assert.ok(handle, 'installCompressionEngine should return an engine handle');
  t.after(async () => {
    await handle.dispose();
  });

  let compaction;
  for (let i = 0; i < 40 && !compaction; i++) {
    compaction = root.get('compaction', false);
    if (!compaction) await new Promise((r) => setTimeout(r, 10));
  }
  assert.ok(compaction, 'ctx.compaction should be registered');
  assert.equal(compaction.config.headroomTokens, 65536);

  const target = { provider: 'anvilcraft-ai', model: 'gemini-4-hydrogen' };
  const abort = new AbortController();
  const runPreStep = () => root.waterfall('agent/pre-step', {
    agent,
    signal: abort.signal,
    modelSelection: target,
  }, () => ({ kind: 'continue' }));

  await assert.rejects(
    runPreStep,
    (error) => {
      assert.equal(error?.code, 'MODEL_SWITCH_COMPACTION_FAILED');
      assert.match(error.message, /threshold 62464/);
      return true;
    },
  );

  // Update headroomTokens without restarting or invoking compactIfNeeded first.
  current = makeResolved({ headroomTokens: 16384 });
  handle.syncConfig();

  assert.equal(compaction.config.headroomTokens, 16384);
  assert.deepEqual(await runPreStep(), { kind: 'continue' });

  totalTokens = 102400;
  await assert.rejects(
    runPreStep,
    (error) => {
      assert.equal(error?.code, 'MODEL_SWITCH_COMPACTION_FAILED');
      assert.match(error.message, /threshold 102400/);
      return true;
    },
  );

  // Setting headroomTokens to 0 means no extra headroom deduction beyond thresholdRatio.
  current = makeResolved({ headroomTokens: 0 });
  handle.syncConfig();
  assert.equal(compaction.config.headroomTokens, 0);
  totalTokens = 102399;
  assert.deepEqual(await runPreStep(), { kind: 'continue' });

  totalTokens = 102400;
  await assert.rejects(
    runPreStep,
    (error) => {
      assert.equal(error?.code, 'MODEL_SWITCH_COMPACTION_FAILED');
      assert.match(error.message, /threshold 102400/);
      return true;
    },
  );
});

test('loading older config without engine.headroomTokens defaults to 32768 and preserves saved 0', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'aux-headroom-'));
  const configDir = path.join(dir, 'config', 'dsh-auxiliary');
  await mkdir(configDir, { recursive: true });
  await writeFile(
    path.join(configDir, 'config.json'),
    JSON.stringify({
      formatVersion: 1,
      revision: 1,
      value: {
        engine: { enabled: true, thresholdRatio: 0.8, retainRatio: 0.16 },
      },
    }),
  );

  const store = new ConfigStore(dir);
  t.after(async () => {
    store.dispose();
    await rm(dir, { recursive: true, force: true });
  });

  let handle = await registerConfig(store, { effect() {} }, Config({}));
  assert.equal(resolvePluginConfig(runtimeConfig(handle.get().value)).engine.headroomTokens, 32768);

  await handle.update({
    engine: { ...handle.get().value.engine, headroomTokens: 0 },
  });
  handle.dispose();

  handle = await registerConfig(store, { effect() {} }, Config({}));
  assert.equal(resolvePluginConfig(runtimeConfig(handle.get().value)).engine.headroomTokens, 0);
  handle.dispose();
});
