import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
const require = createRequire(import.meta.url);

test('翻译选择器显示所有提供商，保留错误并取消迟到请求', async (t) => {
  const dom = new JSDOM('<body></body>', {
    runScripts: 'outside-only',
    pretendToBeVisual: true
  });
  const cleanups = [];
  t.after(() => {
    for (const dispose of cleanups.reverse()) {
      dispose?.();
    }
    dom.window.close();
  });
  let declaration;
  dom.window.fetch ??= async () => { throw new Error('unexpected fetch in test'); };
  dom.window.__ModuleLoader__ = {
    load: (entry) => {
      declaration = entry;
    }
  };
  dom.window.eval(
    await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  );
  const client = declaration.factory((id) =>
    id === '@deepseek-ai/dsh-client-ui-primitives'
      ? { Menu: () => null }
      : require(id)
  );
  const official = {
    id: 'deepseek-official',
    name: '官方 API',
    models: [
      {
        id: 'example',
        name: 'Example',
        reasoning: { efforts: [{ id: 'high', name: 'High' }] }
      }
    ]
  };
  let models = async () => ({
    result: {
      ok: true,
      value: {
        groups: [official, { id: 'foo', name: 'Foo', models: [{ id: 'example', name: '第三方模型' }] }],
        failures: [
          { id: 'deepseek-official', name: '官方 API', message: 'example' },
          { id: 'foo', name: 'Foo', message: 'bar' }
        ]
      }
    }
  });
  const slotRegistrations = [];
  const api = {
    llm: {
      models: () => models(),
      providers: async () => ({
        result: { ok: true, value: { providers: [] } }
      })
    },
    settings: {
      describe: async () => ({ result: { ok: true, value: { writable: false, namespaces: [] } } })
    }
  };
  client.apply({
    dshVersion: '0.3.0-rc.3',
    effect: (fn) => cleanups.push(fn()),
    locale: { register: () => () => {}, bind: () => (key) => key },
    get: () => ({ api }),
    slots: {
      inject: (_name, cb) => cb(),
      register: (opts, comp) => {
        slotRegistrations.push({ opts, comp });
        return () => {};
      }
    }
  });
  assert.equal(slotRegistrations.length, 1);
  assert.equal(slotRegistrations[0].opts.name, 'plugins.bundle.config');
  assert.equal(slotRegistrations[0].opts.key, '@dsh-plugin/dsh-auxiliary');
  const registered = client.createTranslationModelDialog({
    get: () => ({ api })
  });
  assert.deepEqual(Array.from(registered.field), ['translation', 'selection']);
  const value = { provider: 'foo', model: 'example' };
  let changed;
  const control = registered.component({
    value,
    setValue: (next) => {
      changed = next;
    },
    saving: true,
    errors: {}
  });
  assert.equal(typeof control.type, 'function');
  assert.equal(control.type.name, 'ModelSelect');
  assert.equal(control.props.disabled, true);
  control.props.onChange(value);
  assert.equal(changed, value);
  const result = await control.props.loadModels(new AbortController().signal);
  assert.deepEqual(
    Array.from(result.groups, (group) => group.id),
    ['deepseek-official', 'foo']
  );
  assert.equal(result.groups[1].models[0].name, '第三方模型');
  assert.equal(result.groups[0].models[0].reasoning, undefined);
  assert.equal(result.failures.length, 2);
  assert.equal(official.models[0].reasoning.efforts[0].id, 'high');
  models = async () => ({
    result: { ok: false, error: { code: 'unavailable', message: '目录不可用' } }
  });
  await assert.rejects(
    control.props.loadModels(new AbortController().signal),
    /目录不可用/
  );
  let complete;
  models = () =>
    new Promise((resolve) => {
      complete = resolve;
    });
  const controller = new AbortController();
  const pending = control.props.loadModels(controller.signal);
  controller.abort();
  complete({ result: { ok: true, value: { groups: [], failures: [] } } });
  await assert.rejects(pending, /abort/i);
});

test('DSH 0.3.0-rc.3 下没有 connection.api 时通过 remote.models.catalog 加载翻译模型', async (t) => {
  const { Context } = await import('@deepseek-ai/cordis');
  const dom = new JSDOM('<body></body>', { runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close());
  let declaration;
  dom.window.fetch ??= async () => { throw new Error('unexpected fetch in test'); };
  dom.window.__ModuleLoader__ = { load: (entry) => { declaration = entry; } };
  dom.window.eval(await readFile(new URL('../lib/client.js', import.meta.url), 'utf8'));
  const client = declaration.factory((id) =>
    id === '@deepseek-ai/dsh-client-ui-primitives' ? { Menu: () => null } : require(id),
  );

  const root = new Context();
  root.provide('locale', { register: () => () => {}, bind: () => (key) => key });
  root.provide('slots', { inject: () => () => {}, register: () => () => {} });
  root.provide('connection', {});
  root.provide('remote.models', {
    catalog: async () => ({
      ok: true,
      value: {
        groups: [{ id: 'p1', name: 'Provider 1', models: [{ id: 'm1', name: 'M1', reasoning: { efforts: [{ id: 'max', name: 'Max' }] } }] }],
        failures: [],
      },
    }),
  });
  root.provide('remote.llm', { listProviders: async () => ({ ok: true, value: [] }), listConfigurableProviders: async () => ({ ok: true, value: [] }) });
  root.provide('remote.settings', { describe: async () => ({ ok: true, value: { writable: false, hasDocument: false, namespaces: [] } }) });

  let dialog;
  const fiber = root.plugin(client);
  const probe = root.plugin({
    name: 'probe-dialog',
    inject: [],
    apply(ctx) {
      dialog = client.createTranslationModelDialog(ctx);
    },
  });
  t.after(async () => {
    await probe?.dispose();
    await fiber?.dispose();
  });
  await fiber;
  await probe;

  assert(dialog);
  const control = dialog.component({ value: null, setValue: () => {}, saving: false, errors: {} });
  const catalog = await control.props.loadModels(new AbortController().signal);
  assert.deepEqual(Array.from(catalog.groups, (g) => g.id), ['p1']);
  assert.equal(catalog.groups[0].models[0].reasoning, undefined);
});
