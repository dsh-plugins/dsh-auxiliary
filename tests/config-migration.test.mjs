import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ConfigStore } from '@dsh-plugin/dsh-config-api/host';
import { Config, resolvePluginConfig } from '../lib/config.js';
import { registerConfig, runtimeConfig } from '../lib/config-template.js';

test('旧配置包含官方接管字段和已移除的 compactionRetries 时无错迁移，并保留 vision/compact/imagegen', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'auxiliary-models-'));
  const directory = path.join(root, 'config', 'dsh-auxiliary');
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, 'config.json');
  await writeFile(
    file,
    JSON.stringify({
      formatVersion: 1,
      revision: 3,
      value: {
        vision: { maxTokens: 1234, provider: 'foo', model: 'vision', reasoningEffort: 'high' },
        compact: { enabled: true, provider: 'foo', model: 'compact', reasoningEffort: 'high' },
        imagegen: { enabled: true, provider: 'foo', model: 'imagegen', reasoningEffort: 'high' },
        approve: { enabled: true, provider: 'foo', model: 'approve', reasoningEffort: 'high' },
        subagent: { enabled: true, provider: 'foo', model: 'subagent', reasoningEffort: 'high' },
        title: { enabled: true, provider: 'foo', model: 'title', reasoningEffort: 'high' },
        translation: { enabled: true, model: 'example' },
        engine: {
          enabled: true,
          thresholdRatio: 0.75,
          headroomTokens: 16384,
          retainRatio: 0.2,
          compactionRetries: 2,
          maxOverflowRetries: 1,
        },
      },
    }),
  );
  const store = new ConfigStore(root);
  t.after(async () => {
    store.dispose();
    await rm(root, { recursive: true, force: true });
  });
  let handle = await registerConfig(store, { effect() {} }, Config({}));
  assert.equal(handle.get().revision, 4);
  let config = resolvePluginConfig(runtimeConfig(handle.get().value));
  for (const key of ['vision', 'compact', 'imagegen']) {
    assert.equal(config[key].provider, 'foo');
    assert.equal(config[key].model, key);
    assert.equal(config[key].reasoningEffort, 'high');
  }
  assert.equal(config.vision.maxTokens, 1234);
  assert.equal(config.engine.thresholdRatio, 0.75);
  assert.equal(config.engine.headroomTokens, 16384);
  assert.equal(config.engine.retainTail, false);
  assert.equal(config.engine.quoteTokens, 32768);
  assert.equal(config.engine.maxPressureFailures, 3);
  for (const removed of ['approve', 'translation', 'subagent', 'title']) {
    assert.equal(removed in config, false);
  }
  const stored = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(stored.value.compact.selection, {
    provider: 'foo',
    model: 'compact',
    reasoningEffort: 'high',
  });
  assert.equal(Object.hasOwn(stored.value.compact, 'provider'), false);
  assert.equal(Object.hasOwn(stored.value.engine, 'compactionRetries'), false);
  assert.equal(Object.hasOwn(stored.value, 'title'), false);
  assert.equal(Object.hasOwn(stored.value, 'translation'), false);
  assert.equal(Object.hasOwn(stored.value, 'approve'), false);
  assert.equal(Object.hasOwn(stored.value, 'subagent'), false);

  await handle.update({
    compact: { ...handle.get().value.compact, selection: null },
  });
  handle.dispose();
  handle = await registerConfig(
    store,
    { effect() {} },
    Config({ compact: { provider: 'bar', model: 'bootstrap' } }),
  );
  config = resolvePluginConfig(runtimeConfig(handle.get().value));
  assert.equal(handle.get().revision, 5);
  assert.equal(config.compact.provider, '');
  assert.equal(config.compact.enabled, true);
  handle.dispose();
});

test('迁移局部旧配置时，其他分组继续使用部署配置提供的默认模型', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'auxiliary-models-'));
  const directory = path.join(root, 'config', 'dsh-auxiliary');
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, 'config.json'),
    JSON.stringify({
      formatVersion: 1,
      revision: 1,
      value: { vision: { provider: 'foo', model: 'vision' } },
    }),
  );
  const store = new ConfigStore(root);
  t.after(async () => {
    store.dispose();
    await rm(root, { recursive: true, force: true });
  });
  const base = Config({
    compact: {
      enabled: true,
      provider: 'bar',
      model: 'compact',
      reasoningEffort: 'high',
    },
  });
  const handle = await registerConfig(store, { effect() {} }, base);
  const config = resolvePluginConfig(runtimeConfig(handle.get().value));
  assert.equal(config.vision.model, 'vision');
  assert.equal(config.compact.enabled, true);
  assert.equal(config.compact.provider, 'bar');
  assert.equal(config.compact.model, 'compact');
  assert.equal(config.compact.reasoningEffort, 'high');
  handle.dispose();
});
