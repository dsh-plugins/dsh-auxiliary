import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultsFor, validateValues } from '@dsh-plugin/dsh-config-api/host';
import { Config, resolvePluginConfig } from '../lib/config.js';
import { createConfigTemplate, runtimeConfig } from '../lib/config-template.js';

test('config template preserves seeded routes and validates complete nested configuration', () => {
  const template = createConfigTemplate(Config({ vision: { provider: 'p', model: 'm' } }));
  const defaults = defaultsFor(template.fields);
  assert.deepEqual(defaults.vision.selection, { provider: 'p', model: 'm' });
  assert.equal(runtimeConfig(defaults).vision.model, 'm');
  assert.equal(defaults.tool.enabled, true);
  assert.equal(defaults.engine.retainTail, false);
  assert.equal(defaults.engine.retainRatio, 0.16);
  assert.equal(defaults.engine.quoteRatio, 0.16);
  assert.equal(defaults.engine.quoteTokens, 32768);
  assert.equal(defaults.engine.maxPressureFailures, 3);
  assert.equal(defaults.engine.thresholdRatio, 0.9);
  assert.equal(defaults.engine.headroomTokens, 32768);
  assert.equal('compactionRetries' in defaults.engine, false);
  for (const removed of ['approve', 'translation', 'subagent', 'title']) {
    assert.equal(removed in defaults, false, `${removed} should be removed in favor of official DSH auxiliary models`);
  }
  assert(!('视觉模型' in defaults));
  assert.throws(() => validateValues(template.fields, { ...defaults, tool: { ...defaults.tool, maxImageBytes: -1 } }));
  assert.throws(() => validateValues(template.fields, { ...defaults, engine: { ...defaults.engine, thresholdRatio: 2 } }));
  assert.throws(() => validateValues(template.fields, { ...defaults, engine: { ...defaults.engine, headroomTokens: -1 } }));
  assert.throws(() => validateValues(template.fields, { ...defaults, engine: { ...defaults.engine, quoteTokens: -1 } }));
  assert.throws(() => validateValues(template.fields, { ...defaults, engine: { ...defaults.engine, maxPressureFailures: 0 } }));
  assert.throws(() => Config({ engine: { headroomTokens: 1.5 } }), /expected number multiple of 1/);
  assert.throws(() => resolvePluginConfig({ engine: { thresholdRatio: 0.8, headroomTokens: 1.5, retainRatio: 0.16 } }), /headroomTokens must be a non-negative integer/);
  assert.throws(() => resolvePluginConfig({ engine: { thresholdRatio: 0.8, retainTail: true, retainRatio: 0.9 } }), /retainRatio must be less than/);
  // When retainTail is false, retainRatio does not block thresholdRatio.
  assert.equal(resolvePluginConfig({ engine: { thresholdRatio: 0.5, retainTail: false, retainRatio: 0.6 } }).engine.retainTail, false);
  for (const headroomTokens of [0, 16384]) {
    const validated = validateValues(template.fields, { ...defaults, engine: { ...defaults.engine, headroomTokens } });
    assert.equal(resolvePluginConfig(runtimeConfig(validated)).engine.headroomTokens, headroomTokens);
  }
  assert.deepEqual(validateValues(template.fields, JSON.parse(JSON.stringify(defaults))), defaults);
});

test('部署路由缺少提供商或模型时报告配置错误', () => {
  for (const vision of [{ provider: 'foo' }, { model: 'example' }]) {
    assert.throws(() => createConfigTemplate(Config({ vision })), /必须同时配置/);
  }
});
