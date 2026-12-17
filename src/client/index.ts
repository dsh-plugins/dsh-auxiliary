/** Model-catalog enhancements and plugin configuration UI. */
import {
  mountPluginConfig,
  type ClientConfigContextLike,
  type ClientSlotsLike,
} from '@dsh-plugin/dsh-config-api/client';
import { createTranslationModelDialog } from './translation-model.js';
import type { IApiClient } from './api.js';
import { en, zh, type AuxiliaryKey } from './locales.js';
import { startModelCatalogInjection } from './modelCatalogInject.js';
import { startProviderSettingsInjection } from './providerSettingsInject.js';
import { legacyModelEditors, officialModelIntegrations, readDshVersion } from '../compat.js';

export { createTranslationModelDialog } from './translation-model.js';

export const name = '@dsh-plugin/dsh-auxiliary';
export const inject = ['locale', 'connection', 'slots'];

interface ClientContext {
  dshVersion?: string;
  effect(fn: () => void | (() => void)): unknown;
  locale: { register(id: string, dictionaries: unknown): () => void; bind(id: string): (key: AuxiliaryKey) => string };
  slots?: ClientSlotsLike;
  get(name: string): unknown;
  inject?(names: string[], callback: (scope: ClientConfigContextLike) => unknown): unknown;
}

function createDomSettled(): (listener: () => void) => () => void {
  const listeners = new Set<() => void>();
  let observer: MutationObserver | undefined;
  let frame = 0;

  const schedule = (): void => {
    if (frame || listeners.size === 0) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      for (const listener of [...listeners]) {
        listener();
      }
    });
  };

  return (listener) => {
    listeners.add(listener);
    if (!observer) {
      const root = document.body ?? document.documentElement;
      if (root) {
        observer = new MutationObserver(schedule);
        observer.observe(root, { childList: true, subtree: true });
      }
    }
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
        observer?.disconnect();
        observer = undefined;
      }
    };
  };
}

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register('dsh-auxiliary', { zh, en }));
  const dshVersion = readDshVersion(ctx);
  const editors = legacyModelEditors(dshVersion);
  const configCtx: ClientConfigContextLike = {
    get: (key) => ctx.get(key),
    effect: (fn) => ctx.effect(() => fn() ?? (() => {})),
    ...(ctx.slots === undefined ? {} : { slots: ctx.slots }),
    ...(typeof ctx.inject === 'function' ? { inject: ctx.inject.bind(ctx) } : {}),
  };
  const mountedConfig = mountPluginConfig(configCtx, {
    id: 'dsh-auxiliary',
    packageName: name,
    ...(officialModelIntegrations(dshVersion).translation
      ? { dialogs: [createTranslationModelDialog(ctx as { get(name: 'connection'): { api: IApiClient } })] }
      : {}),
  });
  ctx.effect(() => () => mountedConfig.dispose());
  const t = ctx.locale.bind('dsh-auxiliary');
  const api = (ctx.get('connection') as { api: IApiClient }).api;
  ctx.effect(() => {
    const onDomSettled = createDomSettled();
    const stopCatalog = startModelCatalogInjection(api, t, onDomSettled, editors);
    const stopProviders = startProviderSettingsInjection(api, t, onDomSettled);
    return () => { stopProviders(); stopCatalog(); };
  });
}
