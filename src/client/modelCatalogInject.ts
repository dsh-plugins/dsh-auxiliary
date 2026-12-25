/**
 * Model-catalog capability injection.
 *
 * Injects the "Allow image generation" checkbox into each editable `llm-pi-ai`
 * model row so auxiliary image generation can discover eligible models.
 * Input modalities and reasoning levels are natively edited by DSH 0.4.0-alpha.1.
 *
 * @module dsh-auxiliary/client/modelCatalogInject
 */
import type { IApiClient } from './api.js';
import type { AuxiliaryKey } from './locales.js';
import {
  loadModelGenerationCapability,
  saveModelGenerationCapability,
} from './api.js';

type Translate = (key: AuxiliaryKey) => string;

/** Marker attribute on an injected capability block (one per model row). */
const MARK_BLOCK = 'data-dsh-aux-capabilities';
/** Marker attribute on an injected "cannot be marked" notice. */
const MARK_NOTICE = 'data-dsh-aux-notice';
/** Marker attribute on an injected image-generation checkbox. */
const MARK_IMAGE_GEN = 'data-dsh-aux-image-gen';
/** Marker attribute marking a block built for a not-yet-saved draft row. */
const MARK_DRAFT = 'data-dsh-aux-draft';
/** aria-label prefixes of the model-id text input on both shipped languages. */
const MODEL_ID_LABELS = ['模型 ID ', 'Model ID '];
/** aria-label prefixes of the row capacity panel ("context window / max tokens"). */
const CAPACITY_LABEL_PREFIXES = ['上下文窗口 ', 'Context window ', '最大输出 token ', 'Max output tokens '];
/** aria-label of the custom-provider create card's future route input. */
const PROVIDER_ROUTE_LABELS = ['Provider ID'];
/** aria-label of the add-provider flow's route select on both shipped languages. */
const PROVIDER_SELECT_LABELS = ['提供方', 'Provider'];

const lastRowKeyByInput = new WeakMap<Element, string>();

interface CapabilitySpec {
  mark: 'data-dsh-aux-image-gen';
  copy: {
    toggle: 'imageGenToggle';
    description: 'imageGenDescription';
    loading: 'imageGenLoading';
  };
  load: (api: IApiClient, provider: string, model: string) => Promise<{ supported: boolean; writable: boolean }>;
}

const CAPABILITIES: readonly CapabilitySpec[] = [
  {
    mark: MARK_IMAGE_GEN,
    copy: {
      toggle: 'imageGenToggle',
      description: 'imageGenDescription',
      loading: 'imageGenLoading',
    },
    load: loadModelGenerationCapability,
  },
];

interface CheckboxState {
  provider: string;
  model: string;
  supported: boolean;
  writable: boolean;
  busy: boolean;
}

interface PendingFlags {
  'data-dsh-aux-image-gen'?: boolean;
}

type PendingMap = Map<string, PendingFlags>;

interface ProviderInfo {
  provider: string;
  settingsNs: string;
}

interface ProviderDirectory {
  byDisplay: Map<string, ProviderInfo>;
  byRoute: Map<string, ProviderInfo>;
}

interface PiAiModelRow {
  provider: string;
  model: string;
  imageGen?: boolean;
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function isModelIdInput(element: Element): boolean {
  const label = element.getAttribute('aria-label');
  return label !== null && MODEL_ID_LABELS.some((prefix) => label.startsWith(prefix));
}

function rowKey(provider: string, model: string): string {
  return `${provider}\u0000${model}`;
}

function buildCheckbox(
  api: IApiClient,
  t: Translate,
  provider: string,
  model: string,
  spec: CapabilitySpec,
  draft: boolean,
  pending: PendingMap,
): HTMLElement {
  const key = rowKey(provider, model);
  const empty = model.length === 0;
  const state: CheckboxState = { provider, model, supported: false, writable: !empty, busy: !empty };

  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = false;
  input.disabled = true;
  input.style.height = '16px';
  input.style.margin = '0';
  input.style.width = '16px';

  const label = document.createElement('span');
  label.textContent = t(spec.copy.toggle);

  const row = document.createElement('label');
  row.style.alignItems = 'center';
  row.style.display = 'flex';
  row.style.gap = '8px';
  row.style.minHeight = '36px';
  row.append(input, label);

  const hint = document.createElement('span');
  hint.style.color = 'var(--dsw-alias-label-tertiary)';
  hint.style.fontSize = '12px';
  hint.style.lineHeight = '18px';
  hint.textContent = t(spec.copy.description);

  const box = document.createElement('div');
  box.setAttribute(spec.mark, `${provider}\u0000${model}`);
  box.style.display = 'flex';
  box.style.flexDirection = 'column';
  box.style.gap = '4px';
  box.append(row, hint);

  const pendingValue = (): boolean | undefined => pending.get(key)?.[spec.mark];
  const render = (): void => {
    input.checked = state.supported;
    input.disabled = state.busy || !state.writable;
    const marked = pendingValue();
    hint.textContent = empty
      ? t('imageCapabilityNeedsModelId')
      : state.busy
        ? t(spec.copy.loading)
        : marked !== undefined
          ? t('imageCapabilityPending')
          : t(spec.copy.description);
  };

  if (empty) {
    state.supported = false;
    state.busy = false;
    render();
  } else if (pendingValue() !== undefined) {
    state.supported = pendingValue() === true;
    state.writable = true;
    state.busy = false;
    render();
  } else if (draft) {
    state.supported = false;
    state.writable = true;
    state.busy = false;
    render();
  } else {
    void spec.load(api, provider, model).then((capability) => {
      const marked = pendingValue();
      state.supported = marked === undefined ? capability.supported : marked;
      state.writable = capability.writable;
      state.busy = false;
      render();
    }).catch(() => {
      state.writable = false;
      state.busy = false;
      render();
    });
  }

  input.addEventListener('change', () => {
    if (empty || state.busy || !state.writable) return;
    state.supported = input.checked;
    pending.set(key, { ...pending.get(key), [spec.mark]: state.supported });
    render();
  });

  return box;
}

function buildCapabilityBlock(
  api: IApiClient,
  t: Translate,
  provider: string,
  model: string,
  draft: boolean,
  pending: PendingMap,
): HTMLElement {
  const block = document.createElement('div');
  block.setAttribute(MARK_BLOCK, `${provider}\u0000${model}`);
  if (draft) block.setAttribute(MARK_DRAFT, '');
  block.style.borderTop = '1px solid var(--dsw-alias-border-l2)';
  block.style.display = 'flex';
  block.style.flexDirection = 'column';
  block.style.gap = '4px';
  block.style.gridColumn = '1 / -1';
  block.style.marginTop = '8px';
  block.style.padding = '8px 4px 2px';
  for (const spec of CAPABILITIES) {
    block.append(buildCheckbox(api, t, provider, model, spec, draft, pending));
  }
  return block;
}

function buildNotice(t: Translate, key: 'imageCapabilityUnsupported' | 'imageCapabilitySaveFirst'): HTMLElement {
  const notice = document.createElement('div');
  notice.setAttribute(MARK_NOTICE, '');
  notice.style.color = 'var(--dsw-alias-label-tertiary)';
  notice.style.fontSize = '12px';
  notice.style.lineHeight = '18px';
  notice.style.padding = '8px 4px 2px';
  notice.textContent = t(key);
  return notice;
}

function entryOf(input: Element): HTMLElement | null {
  const entry = input.parentElement?.parentElement;
  return entry instanceof HTMLElement ? entry : null;
}

function capacityPanelOf(entry: Element): HTMLElement | undefined {
  for (const child of entry.children) {
    if (child.getAttribute(MARK_BLOCK) !== null) continue;
    const labels = [...child.querySelectorAll('input')]
      .map((input) => input.getAttribute('aria-label') ?? '')
      .filter((label) => CAPACITY_LABEL_PREFIXES.some((prefix) => label.startsWith(prefix)));
    if (labels.length > 0) return child as HTMLElement;
  }
  return undefined;
}

function migratePending(pending: PendingMap, from: string, to: string): void {
  const flags = pending.get(from);
  if (flags === undefined) return;
  pending.set(to, { ...pending.get(to), ...flags });
  pending.delete(from);
}

function inheritRowFlags(previous: PiAiModelRow, pending: PendingMap, key: string): void {
  const inherited: PendingFlags = {};
  if (previous.imageGen !== undefined) inherited[MARK_IMAGE_GEN] = previous.imageGen;
  pending.set(key, { ...inherited, ...pending.get(key) });
}

function injectRow(
  api: IApiClient,
  t: Translate,
  input: Element,
  provider: string,
  model: string,
  draft: boolean,
  entries: ReadonlyArray<PiAiModelRow>,
  pending: PendingMap,
): void {
  const entry = entryOf(input);
  if (entry === null) return;
  const panel = capacityPanelOf(entry);
  if (panel === undefined) {
    entry.querySelector(`[${MARK_BLOCK}]`)?.remove();
    return;
  }
  const key = rowKey(provider, model);
  const existing = entry.querySelector(`[${MARK_BLOCK}]`);
  if (existing !== null) {
    const existingKey = existing.getAttribute(MARK_BLOCK);
    const fresh = existingKey === key && (existing.hasAttribute(MARK_DRAFT) === draft);
    if (fresh) return;
    if (existingKey !== null && existingKey !== key && existingKey.slice(0, existingKey.indexOf('\u0000')) === provider) {
      const previous = entries.find((row) => rowKey(row.provider, row.model) === existingKey);
      if (previous !== undefined) inheritRowFlags(previous, pending, key);
      migratePending(pending, existingKey, key);
    }
    existing.remove();
  }
  entry.querySelector(`[${MARK_NOTICE}]`)?.remove();
  panel.append(buildCapabilityBlock(api, t, provider, model, draft, pending));
}

function injectNotice(
  input: Element,
  t: Translate,
  key: 'imageCapabilityUnsupported' | 'imageCapabilitySaveFirst',
): void {
  const entry = entryOf(input);
  if (entry === null) return;
  entry.querySelector(`[${MARK_BLOCK}]`)?.remove();
  if (entry.querySelector(`[${MARK_NOTICE}]`) !== null) return;
  entry.append(buildNotice(t, key));
}

function providerInfoOf(input: Element, directory: ProviderDirectory): ProviderInfo | undefined {
  let node: Element | null = input.parentElement;
  while (node !== null && node !== document.body) {
    for (const candidate of node.querySelectorAll<HTMLInputElement>('input[aria-label]')) {
      const label = candidate.getAttribute('aria-label');
      if (label !== null && PROVIDER_ROUTE_LABELS.includes(label)) {
        const route = candidate.value.trim();
        if (route.length > 0) return { provider: route, settingsNs: 'llm-pi-ai' };
      }
    }
    for (const candidate of node.querySelectorAll<HTMLSelectElement>('select[aria-label]')) {
      const label = candidate.getAttribute('aria-label');
      if (label !== null && PROVIDER_SELECT_LABELS.includes(label)) {
        const route = candidate.value.trim();
        const info = route.length > 0 ? directory.byRoute.get(route) : undefined;
        if (info !== undefined) return info;
      }
    }
    node = node.parentElement;
  }

  const card = input.closest('li');
  if (card === null) return undefined;
  for (const span of card.querySelectorAll('span')) {
    const text = span.textContent?.trim() ?? '';
    if (text.length === 0) continue;
    const info = directory.byDisplay.get(text) ?? directory.byRoute.get(text);
    if (info !== undefined) return info;
  }
  return undefined;
}

function rowBlockPresent(key: string): boolean {
  return [...document.querySelectorAll<HTMLElement>(`[${MARK_BLOCK}]`)].some((block) => block.getAttribute(MARK_BLOCK) === key);
}

const PENDING_WRITE_QUIET_MS = 800;
const pendingQuietSince = new Map<string, number>();

async function applyPendingMarks(
  api: IApiClient,
  entries: ReadonlyArray<PiAiModelRow>,
  pending: PendingMap,
  reschedule: () => void,
): Promise<boolean> {
  let applied = false;
  for (const [key, flags] of pending) {
    const sep = key.indexOf('\u0000');
    const provider = key.slice(0, sep);
    const model = key.slice(sep + 1);
    if (!entries.some((entry) => entry.provider === provider && entry.model === model)) continue;
    if (rowBlockPresent(key)) {
      pendingQuietSince.delete(key);
      continue;
    }
    const quietSince = pendingQuietSince.get(key);
    if (quietSince === undefined) {
      pendingQuietSince.set(key, Date.now());
      reschedule();
      continue;
    }
    if (Date.now() - quietSince < PENDING_WRITE_QUIET_MS) {
      reschedule();
      continue;
    }
    try {
      if (flags['data-dsh-aux-image-gen'] !== undefined) {
        await saveModelGenerationCapability(api, provider, model, flags['data-dsh-aux-image-gen']);
      }
    } catch {
      continue;
    }
    pendingQuietSince.delete(key);
    pending.delete(key);
    applied = true;
  }
  return applied;
}

function sweep(
  api: IApiClient,
  t: Translate,
  entries: ReadonlyArray<PiAiModelRow>,
  catalogKeys: ReadonlySet<string>,
  directory: ProviderDirectory,
  pending: PendingMap,
): void {
  const inputs = document.querySelectorAll('input[aria-label]');
  for (const input of inputs) {
    if (!isModelIdInput(input)) continue;
    const value = (input as HTMLInputElement).value.trim();
    const info = providerInfoOf(input, directory);
    if (info === undefined) continue;
    if (value.length === 0) {
      if (info.settingsNs === 'llm-pi-ai') {
        injectRow(api, t, input, info.provider, '', true, entries, pending);
      } else {
        injectNotice(input, t, 'imageCapabilityUnsupported');
      }
      continue;
    }
    const key = rowKey(info.provider, value);
    const previousKey = lastRowKeyByInput.get(input);
    if (previousKey !== undefined && previousKey !== key && previousKey.slice(0, previousKey.indexOf('\u0000')) === info.provider) {
      const previous = entries.find((row) => rowKey(row.provider, row.model) === previousKey);
      if (previous !== undefined) inheritRowFlags(previous, pending, key);
      migratePending(pending, previousKey, key);
    }
    lastRowKeyByInput.set(input, key);
    const saved = entries.some((entry) => entry.provider === info.provider && entry.model === value);
    if (saved || info.settingsNs === 'llm-pi-ai') {
      const draft = !saved && info.settingsNs === 'llm-pi-ai' && !catalogKeys.has(key);
      if (saved || draft) {
        injectRow(api, t, input, info.provider, value, draft, entries, pending);
        continue;
      }
    }
    injectNotice(input, t, info.settingsNs === 'llm-pi-ai' ? 'imageCapabilitySaveFirst' : 'imageCapabilityUnsupported');
  }
}

async function piAiModelState(api: IApiClient): Promise<{
  entries: Array<PiAiModelRow>;
  catalogKeys: Set<string>;
}> {
  const response = await api.settings.describe({});
  if (!response.result.ok) return { entries: [], catalogKeys: new Set() };
  const namespace = response.result.value.namespaces.find((entry) => entry.ns === 'llm-pi-ai');
  if (namespace === undefined) return { entries: [], catalogKeys: new Set() };
  const userProviders = recordOf(recordOf(namespace.user)?.providers);
  const rows: Array<PiAiModelRow> = [];
  for (const [provider, profile] of Object.entries(userProviders ?? {})) {
    const rawModels = recordOf(profile)?.models;
    if (!Array.isArray(rawModels)) continue;
    for (const model of rawModels) {
      const userRow = recordOf(model);
      if (userRow === undefined || typeof userRow.id !== 'string' || userRow.id.length === 0) continue;
      rows.push({
        provider,
        model: userRow.id,
        imageGen: userRow.imageGeneration === true,
      });
    }
  }
  const baseProviders = recordOf(recordOf(namespace.base)?.providers);
  const catalogKeys = new Set<string>();
  for (const [provider, profile] of Object.entries(baseProviders ?? {})) {
    const models = recordOf(profile)?.models;
    if (!Array.isArray(models)) continue;
    for (const model of models) {
      const row = recordOf(model);
      if (row !== undefined && typeof row.id === 'string' && row.id.length > 0) {
        catalogKeys.add(rowKey(provider, row.id));
      }
    }
  }
  return { entries: rows, catalogKeys };
}

async function providerDirectory(api: IApiClient): Promise<ProviderDirectory> {
  const response = await api.llm.providers({});
  if (!response.result.ok) return { byDisplay: new Map(), byRoute: new Map() };
  const byDisplay = new Map<string, ProviderInfo>();
  const byRoute = new Map<string, ProviderInfo>();
  for (const provider of response.result.value.providers) {
    const info: ProviderInfo = { provider: provider.provider, settingsNs: provider.settingsNs ?? '' };
    byRoute.set(provider.provider, info);
    if (typeof provider.displayName === 'string' && provider.displayName.length > 0) {
      byDisplay.set(provider.displayName, info);
    }
  }
  return { byDisplay, byRoute };
}

/**
 * Start watching the settings page and keeping the injected image-generation
 * checkboxes fresh. The owner cancels pending writes and removes injected nodes.
 */
export function startModelCatalogInjection(
  api: IApiClient,
  t: Translate,
  onDomSettled?: (listener: () => void) => () => void,
): () => void {
  let entries: Array<PiAiModelRow> = [];
  let catalogKeys: Set<string> = new Set();
  let directory: ProviderDirectory = { byDisplay: new Map(), byRoute: new Map() };
  const pending: PendingMap = new Map();
  let scheduled = false;
  let refreshTimer: number | undefined;
  let disposed = false;
  const upstream = api;
  api = {
    ...upstream,
    settings: {
      ...upstream.settings,
      update: input => disposed
        ? Promise.reject(new Error('dsh-auxiliary unloaded'))
        : upstream.settings.update(input),
    },
  };

  let entriesLoaded = false;

  const run = async (): Promise<void> => {
    if (disposed) return;
    const applied = await applyPendingMarks(api, entries, pending, () => {
      window.setTimeout(() => {
        if (!disposed) schedule();
      }, PENDING_WRITE_QUIET_MS + 60);
    }).catch(() => false);
    if (disposed || !entriesLoaded) return;
    sweep(api, t, entries, catalogKeys, directory, pending);
    if (applied) schedule();
  };

  const schedule = (): void => {
    if (disposed) return;
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        if (disposed) return;
        void run();
      });
    }
    if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(() => {
      refreshTimer = undefined;
      if (disposed) return;
      void Promise.all([piAiModelState(api), providerDirectory(api)]).then(([state, providers]) => {
        if (disposed) return;
        const directoryChanged = state.entries.length !== entries.length
          || state.catalogKeys.size !== catalogKeys.size
          || providers.byDisplay.size !== directory.byDisplay.size
          || providers.byRoute.size !== directory.byRoute.size
          || state.entries.some((entry, index) => {
            const current = entries[index];
            return current === undefined || current.provider !== entry.provider || current.model !== entry.model;
          })
          || [...state.catalogKeys].some((key) => !catalogKeys.has(key))
          || [...providers.byDisplay.entries()].some(([display, info]) => {
            const current = directory.byDisplay.get(display);
            return current === undefined || current.provider !== info.provider || current.settingsNs !== info.settingsNs;
          })
          || [...providers.byRoute.entries()].some(([route, info]) => {
            const current = directory.byRoute.get(route);
            return current === undefined || current.provider !== info.provider || current.settingsNs !== info.settingsNs;
          });
        if (directoryChanged) {
          entries = state.entries;
          catalogKeys = state.catalogKeys;
          directory = providers;
          run();
        }
      }).catch(() => {});
    }, 150);
  };

  const refreshEntries = (): void => {
    void Promise.all([piAiModelState(api), providerDirectory(api)]).then(([state, providers]) => {
      if (disposed) return;
      entries = state.entries;
      catalogKeys = state.catalogKeys;
      directory = providers;
      entriesLoaded = true;
      schedule();
    }).catch(() => {});
  };

  refreshEntries();
  let stopObserving: () => void;
  if (onDomSettled !== undefined) {
    stopObserving = onDomSettled(schedule);
  } else {
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    stopObserving = () => observer.disconnect();
  }
  const onIdentityInput = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const label = target.getAttribute('aria-label');
    if (label !== null && (
      PROVIDER_ROUTE_LABELS.includes(label)
      || PROVIDER_SELECT_LABELS.includes(label)
      || isModelIdInput(target)
    )) schedule();
  };
  document.addEventListener('input', onIdentityInput, true);
  schedule();

  return () => {
    disposed = true;
    if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
    stopObserving();
    document.removeEventListener('input', onIdentityInput, true);
    pending.clear();
    pendingQuietSince.clear();
    document.querySelectorAll(`[${MARK_BLOCK}], [${MARK_NOTICE}]`).forEach(node => node.remove());
  };
}
