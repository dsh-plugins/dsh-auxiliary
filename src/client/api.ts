/** 模型目录通过 DSH `remote.*`（或旧版 `connection.api`）读写。 */
import type { ConfigModelList } from '@dsh-plugin/dsh-config-api/client';
export interface SettingsNamespaceView { ns: string; value: unknown; user: unknown; base?: unknown; revision: number }
interface RpcError { code: string; message: string; details?: unknown }
type RemoteResult<T> = { ok: true; value: T } | { ok: false; error: RpcError };
interface RpcResponse<T> { result: RemoteResult<T> }
export type SettingsPathOp = { op: 'unset'; path: readonly string[] }
  | { op: 'set'; path: readonly string[]; value: unknown };
export type ProviderDirectoryEntry = {
  provider: string;
  displayName: string;
  settingsNs?: string;
  settingsPath?: readonly string[];
  active?: boolean;
  declared?: boolean;
};
export interface IApiClient {
  llm: {
    models(input: object): Promise<RpcResponse<ConfigModelList>>;
    providers(input: object): Promise<RpcResponse<{ providers: Array<ProviderDirectoryEntry> }>>;
  };
  settings: {
    describe(input: object): Promise<RpcResponse<{ namespaces: SettingsNamespaceView[]; writable: boolean }>>;
    update(input: { ns: string; patch: unknown; expectedRevision?: number }): Promise<RpcResponse<SettingsNamespaceView>>;
    mutate?(input: { ns: string; ops: readonly SettingsPathOp[]; expectedRevision?: number }): Promise<RpcResponse<SettingsNamespaceView>>;
  };
}
export interface ClientApiContext {
  get?(name: string): unknown;
  inject?(names: string[], callback: (scope: any) => unknown): unknown;
  effect?(fn: () => void | (() => void)): unknown;
}

interface RemoteSettingsFace {
  describe(): Promise<RemoteResult<{ namespaces: SettingsNamespaceView[]; writable: boolean }>>;
  update?(ns: string, patch: Record<string, unknown>, expectedRevision?: number): Promise<RemoteResult<SettingsNamespaceView>>;
  mutate?(ns: string, ops: readonly SettingsPathOp[], expectedRevision?: number): Promise<RemoteResult<SettingsNamespaceView>>;
}

interface RemoteModelsFace {
  catalog(): Promise<RemoteResult<ConfigModelList>>;
}

interface RemoteSessionFace {
  modelCatalog(): Promise<RemoteResult<ConfigModelList>>;
}

interface RemoteLlmFace {
  listProviders?(): Promise<RemoteResult<readonly { id: string; name?: string; label?: string }[]>>;
  listConfigurableProviders?(): Promise<RemoteResult<readonly {
    provider: string;
    displayName: string;
    settingsNs: string;
    settingsPath?: readonly string[];
    declared?: boolean;
  }[]>>;
}

const REMOTE_WAIT_TIMEOUT_MS = 5000;

function transportError<T>(message: string): RpcResponse<T> {
  return { result: { ok: false, error: { code: 'transport', message } } };
}

async function wrapRemoteCall<T>(call: () => Promise<RemoteResult<T>>): Promise<RpcResponse<T>> {
  try {
    return { result: await call() };
  } catch (error) {
    return transportError(error instanceof Error ? error.message : String(error));
  }
}

function isRemoteSettings(value: unknown): value is RemoteSettingsFace {
  const face = recordOf(value);
  return face !== undefined && typeof face.describe === 'function';
}

function isRemoteModels(value: unknown): value is RemoteModelsFace {
  const face = recordOf(value);
  return face !== undefined && typeof face.catalog === 'function';
}

function isRemoteSession(value: unknown): value is RemoteSessionFace {
  const face = recordOf(value);
  return face !== undefined && typeof face.modelCatalog === 'function';
}

function isRemoteLlm(value: unknown): value is RemoteLlmFace {
  const face = recordOf(value);
  return face !== undefined && (typeof face.listConfigurableProviders === 'function' || typeof face.listProviders === 'function');
}

function readLegacyApi(ctx: ClientApiContext): IApiClient | undefined {
  const connection = recordOf(ctx.get?.('connection'));
  const api = recordOf(connection?.api);
  if (api === undefined) return undefined;
  const settings = recordOf(api.settings);
  const llm = recordOf(api.llm);
  if (typeof settings?.describe === 'function' || typeof llm?.models === 'function' || typeof llm?.providers === 'function') {
    return api as unknown as IApiClient;
  }
  return undefined;
}

function readRemoteMember<T>(
  source: ClientApiContext | undefined,
  name: string,
  check: (value: unknown) => value is T,
): T | undefined {
  const direct = source?.get?.(`remote.${name}`);
  if (check(direct)) return direct;
  const remote = recordOf(source?.get?.('remote'));
  const nested = remote?.[name];
  return check(nested) ? nested : undefined;
}

/**
 * Resolve host RPCs from legacy `connection.api` when present, or DSH 0.3+ `remote.*`
 * Typert namespaces (`remote.settings`, `remote.llm`, `remote.models`).
 */
export function createApiClient(ctx: ClientApiContext): IApiClient {
  const legacy = readLegacyApi(ctx);
  if (legacy !== undefined) return legacy;

  let disposed = false;
  const disposers = new Set<() => void>();
  ctx.effect?.(() => () => {
    disposed = true;
    for (const stop of [...disposers]) stop();
    disposers.clear();
  });

  type Slot<T> = {
    value: T | undefined;
    watching: boolean;
    waiters: Set<(value: T | undefined) => void>;
  };
  const slots = new Map<string, Slot<unknown>>();

  const notify = <T>(slot: Slot<T>, value: T | undefined): void => {
    slot.value = value;
    if (value !== undefined) {
      for (const resolve of [...slot.waiters]) resolve(value);
    }
  };

  const ensureSlot = <T>(name: string, check: (value: unknown) => value is T): Slot<T> => {
    let slot = slots.get(name) as Slot<T> | undefined;
    if (!slot) {
      slot = { value: readRemoteMember(ctx, name, check), watching: false, waiters: new Set() };
      slots.set(name, slot as Slot<unknown>);
    } else if (slot.value === undefined) {
      const current = readRemoteMember(ctx, name, check);
      if (current !== undefined) slot.value = current;
    }
    if (!slot.watching && !disposed && typeof ctx.inject === 'function') {
      slot.watching = true;
      const mount = (scope: ClientApiContext) => {
        if (disposed) return;
        const mounted = readRemoteMember(scope, name, check);
        if (mounted === undefined) return;
        notify(slot!, mounted);
        scope.effect?.(() => () => {
          if (slot!.value === mounted) slot!.value = undefined;
        });
      };
      ctx.inject([`remote.${name}`], mount);
      ctx.inject(['remote'], mount);
    }
    return slot;
  };

  const waitForSlot = async <T>(name: string, check: (value: unknown) => value is T): Promise<T | undefined> => {
    const legacyNow = readLegacyApi(ctx);
    if (legacyNow !== undefined) return undefined;
    const immediate = readRemoteMember(ctx, name, check);
    if (immediate !== undefined) return immediate;
    if (disposed || typeof ctx.inject !== 'function') return undefined;

    const slot = ensureSlot(name, check);
    if (slot.value !== undefined) return slot.value;

    return await new Promise<T | undefined>((resolve) => {
      let settled = false;
      const finish = (value: T | undefined) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        slot.waiters.delete(finish);
        disposers.delete(cancel);
        resolve(value);
      };
      const cancel = () => finish(undefined);
      const timer = setTimeout(() => finish(undefined), REMOTE_WAIT_TIMEOUT_MS);
      slot.waiters.add(finish);
      disposers.add(cancel);
    });
  };

  const getSettings = async (): Promise<RemoteSettingsFace | undefined> =>
    waitForSlot('settings', isRemoteSettings);

  const getModelsOrSession = async (): Promise<{ models?: RemoteModelsFace; session?: RemoteSessionFace }> => {
    const modelsNow = readRemoteMember(ctx, 'models', isRemoteModels);
    if (modelsNow !== undefined) return { models: modelsNow };
    const sessionNow = readRemoteMember(ctx, 'session', isRemoteSession);
    if (sessionNow !== undefined) return { session: sessionNow };
    if (disposed || typeof ctx.inject !== 'function') return {};

    const modelsSlot = ensureSlot('models', isRemoteModels);
    if (modelsSlot.value !== undefined) return { models: modelsSlot.value };
    const sessionSlot = ensureSlot('session', isRemoteSession);
    if (sessionSlot.value !== undefined) return { session: sessionSlot.value };

    return await new Promise((resolve) => {
      let settled = false;
      const finish = (result: { models?: RemoteModelsFace; session?: RemoteSessionFace }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        modelsSlot.waiters.delete(onModels);
        sessionSlot.waiters.delete(onSession);
        disposers.delete(cancel);
        resolve(result);
      };
      const onModels = (models: RemoteModelsFace | undefined) => {
        if (models !== undefined) finish({ models });
      };
      const onSession = (session: RemoteSessionFace | undefined) => {
        if (session !== undefined) finish({ session });
      };
      const cancel = () => finish({});
      const timer = setTimeout(() => finish({}), REMOTE_WAIT_TIMEOUT_MS);
      modelsSlot.waiters.add(onModels);
      sessionSlot.waiters.add(onSession);
      disposers.add(cancel);
    });
  };

  return {
    llm: {
      async models() {
        const legacyNow = readLegacyApi(ctx);
        if (legacyNow?.llm?.models) return legacyNow.llm.models({});
        const { models, session } = await getModelsOrSession();
        if (models) return wrapRemoteCall(() => models.catalog());
        if (session) return wrapRemoteCall(() => session.modelCatalog());
        return transportError('dsh-auxiliary: remote.models is unavailable');
      },
      async providers() {
        const legacyNow = readLegacyApi(ctx);
        if (legacyNow?.llm?.providers) return legacyNow.llm.providers({});
        const remoteLlm = await waitForSlot('llm', isRemoteLlm);
        if (!remoteLlm) return transportError('dsh-auxiliary: remote.llm is unavailable');

        const [registered, declared] = await Promise.all([
          typeof remoteLlm.listProviders === 'function'
            ? wrapRemoteCall(() => remoteLlm.listProviders!())
            : Promise.resolve<RpcResponse<readonly { id: string; name?: string; label?: string }[]>>({ result: { ok: true, value: [] } }),
          typeof remoteLlm.listConfigurableProviders === 'function'
            ? wrapRemoteCall(() => remoteLlm.listConfigurableProviders!())
            : Promise.resolve<RpcResponse<readonly {
                provider: string;
                displayName: string;
                settingsNs: string;
                settingsPath?: readonly string[];
                declared?: boolean;
              }[]>>({ result: { ok: true, value: [] } }),
        ]);

        if (!registered.result.ok) return { result: registered.result };
        if (!declared.result.ok) return { result: declared.result };

        const active = new Set(registered.result.value.map((entry) => entry.id));
        const declaredKeys = new Set(declared.result.value.map((entry) => entry.provider));
        const providers: ProviderDirectoryEntry[] = declared.result.value.map((entry) => ({
          provider: entry.provider,
          displayName: entry.displayName,
          settingsNs: entry.settingsNs,
          settingsPath: [...(entry.settingsPath ?? [])],
          active: active.has(entry.provider),
          ...(entry.declared === undefined ? {} : { declared: entry.declared }),
        }));
        for (const entry of registered.result.value) {
          if (declaredKeys.has(entry.id)) continue;
          providers.push({
            provider: entry.id,
            displayName: entry.name ?? entry.label ?? entry.id,
            settingsNs: '',
            settingsPath: [],
            active: true,
          });
        }
        return { result: { ok: true, value: { providers } } };
      },
    },
    settings: {
      async describe() {
        const legacyNow = readLegacyApi(ctx);
        if (legacyNow?.settings?.describe) return legacyNow.settings.describe({});
        const remoteSettings = await getSettings();
        if (!remoteSettings) return transportError('dsh-auxiliary: remote.settings is unavailable');
        return wrapRemoteCall(() => remoteSettings.describe());
      },
      async update(input) {
        const legacyNow = readLegacyApi(ctx);
        if (legacyNow?.settings?.update) return legacyNow.settings.update(input);
        const remoteSettings = await getSettings();
        if (!remoteSettings || typeof remoteSettings.update !== 'function') {
          return transportError('dsh-auxiliary: remote.settings.update is unavailable');
        }
        return wrapRemoteCall(() =>
          remoteSettings.update!(input.ns, recordOf(input.patch) ?? {}, input.expectedRevision),
        );
      },
      async mutate(input) {
        const legacyNow = readLegacyApi(ctx);
        if (legacyNow?.settings?.mutate) return legacyNow.settings.mutate(input);
        const remoteSettings = await getSettings();
        if (!remoteSettings) return transportError('dsh-auxiliary: remote.settings is unavailable');
        if (typeof remoteSettings.mutate === 'function') {
          return wrapRemoteCall(() =>
            remoteSettings.mutate!(input.ns, input.ops, input.expectedRevision),
          );
        }
        if (typeof remoteSettings.update === 'function') {
          const patch: Record<string, unknown> = {};
          for (const op of input.ops) {
            if (op.op !== 'set' || op.path.length === 0) {
              return transportError('dsh-auxiliary: remote.settings.mutate is unavailable');
            }
            let cursor = patch;
            for (const segment of op.path.slice(0, -1)) {
              const existing = recordOf(cursor[segment]);
              if (existing !== undefined) {
                cursor = existing;
              } else {
                const next: Record<string, unknown> = {};
                cursor[segment] = next;
                cursor = next;
              }
            }
            cursor[op.path[op.path.length - 1]] = op.value;
          }
          return wrapRemoteCall(() =>
            remoteSettings.update!(input.ns, patch, input.expectedRevision),
          );
        }
        return transportError('dsh-auxiliary: remote.settings.mutate is unavailable');
      },
    },
  };
}

type ConfigurableProviderView = ProviderDirectoryEntry;
/** Additional local validation code used before an RPC write. */
type LocalAuxiliaryErrorCode = 'invalid-route' | 'image-capability-unavailable';

/** Structured error raised by an auxiliary API operation. */
export class AuxiliaryApiError extends Error {
  /** Machine-readable RPC or local validation code. */
  readonly code: RpcError['code'] | LocalAuxiliaryErrorCode;
  /** Wire details when the Host supplied them. */
  readonly details: unknown;

  constructor(
    code: RpcError['code'] | LocalAuxiliaryErrorCode,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = 'AuxiliaryApiError';
    this.code = code;
    this.details = details;
  }
}

/** Unwrap a unary RPC response without discarding its discriminant code. */
export function valueOf<T>(response: RpcResponse<T>): T {
  if (!response.result.ok) {
    throw new AuxiliaryApiError(
      response.result.error.code,
      response.result.error.message,
      response.result.error.details,
    );
  }
  return response.result.value;
}

/** One user-editable llm-pi-ai provider route, with its catalog display name. */
export interface PiAiProviderRef {
  /** Provider route key (`lanqin-gpt`, `anvilcraft-ai`, …). */
  id: string;
  /** Display name shown by the Models catalog card header. */
  name: string;
}

/** Every provider route whose models live in the user-editable llm-pi-ai namespace. */
export async function loadPiAiProviders(api: IApiClient): Promise<PiAiProviderRef[]> {
  const value = valueOf(await api.llm.providers({}));
  return value.providers
    .filter((entry: ConfigurableProviderView) => entry.settingsNs === 'llm-pi-ai')
    .map((entry: ConfigurableProviderView) => ({ id: entry.provider, name: entry.displayName }));
}

/** Image-input declaration of one editable llm-pi-ai model row. */
export interface ModelImageCapability {
  /** Whether the provider has a user-owned llm-pi-ai model row for this id. */
  available: boolean;
  /** Whether the model currently declares image input. */
  supported: boolean;
  /** Whether the Host settings provider accepts writes. */
  writable: boolean;
}

/** Narrow an unknown settings value to a plain record. */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** Read a modality declaration without admitting arbitrary wire values. */
function modalitiesOf(value: unknown): readonly string[] | undefined {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
    ? value
    : undefined;
}

/** A located user-owned model row inside the llm-pi-ai namespace. */
interface PiAiModelLocation {
  namespace: SettingsNamespaceView;
  models: Array<Record<string, unknown>>;
  modelIndex: number;
}

/** Locate the user-owned model row for one provider/model pair. */
function locatePiAiModel(namespace: SettingsNamespaceView, provider: string, model: string): PiAiModelLocation | undefined {
  const providers = recordOf(recordOf(namespace.user)?.providers);
  const providerProfile = providers === undefined ? undefined : recordOf(providers[provider]);
  const rawModels = providerProfile?.models;
  if (!Array.isArray(rawModels)) return undefined;
  const models = rawModels.map(recordOf);
  if (models.some((entry) => entry === undefined)) return undefined;
  const typedModels = models as Array<Record<string, unknown>>;
  const modelIndex = typedModels.findIndex((entry) => entry.id === model);
  if (modelIndex < 0) return undefined;
  return { namespace, models: typedModels, modelIndex };
}

/** Read the effective image-input declaration of one editable llm-pi-ai model. */
export async function loadModelImageCapability(api: IApiClient, provider: string, model: string): Promise<ModelImageCapability> {
  const settings = valueOf(await api.settings.describe({}));
  const namespace = settings.namespaces.find((entry) => entry.ns === 'llm-pi-ai');
  const location = namespace === undefined ? undefined : locatePiAiModel(namespace, provider, model);
  if (location === undefined) return { available: false, supported: false, writable: settings.writable };

  const providers = recordOf(recordOf(location.namespace.value)?.providers);
  const resolvedProfile = providers === undefined ? undefined : recordOf(providers[provider]);
  const resolvedModels = Array.isArray(resolvedProfile?.models)
    ? resolvedProfile.models.map(recordOf).filter((entry): entry is Record<string, unknown> => entry !== undefined)
    : [];
  const resolvedModel = resolvedModels.find((entry) => entry.id === model) ?? location.models[location.modelIndex];
  const modelInput = modalitiesOf(resolvedModel?.input);
  const defaultInput = modalitiesOf(resolvedProfile?.defaultInput);
  const supported = (modelInput !== undefined && modelInput.length > 0 ? modelInput : defaultInput)?.includes('image') ?? false;
  return { available: true, supported, writable: settings.writable };
}

/** Write one editable llm-pi-ai model's image-input declaration, preserving sibling rows. */
export async function saveModelImageCapability(
  api: IApiClient,
  provider: string,
  model: string,
  supported: boolean,
): Promise<ModelImageCapability> {
  const settings = valueOf(await api.settings.describe({}));
  const namespace = settings.namespaces.find((entry) => entry.ns === 'llm-pi-ai');
  const location = namespace === undefined ? undefined : locatePiAiModel(namespace, provider, model);
  if (location === undefined || !settings.writable) {
    throw new AuxiliaryApiError(
      'image-capability-unavailable',
      'dsh-auxiliary: the selected model does not expose an editable llm-pi-ai model row',
    );
  }
  const models = location.models.map((entry, index) => index === location.modelIndex
    ? { ...entry, input: supported ? ['text', 'image'] : ['text'] }
    : entry);
  valueOf(await api.settings.update({
    ns: 'llm-pi-ai',
    patch: { providers: { [provider]: { models } } },
    expectedRevision: location.namespace.revision,
  }));
  return { available: true, supported, writable: true };
}

/**
 * Image-generation declaration of one editable llm-pi-ai model row.
 *
 * Unlike image input, pi-ai has no schema field for generation, so the flag
 * lives in the user-owned row as a plugin-owned `imageGeneration` boolean: the
 * settings service persists the raw user section (unknown keys survive), while
 * pi-ai's own schema resolution strips the key from every derived view. Reads
 * therefore go to the raw row directly — the resolved profile models would
 * never carry the flag.
 */
export interface ModelGenerationCapability {
  /** Whether the provider has a user-owned llm-pi-ai model row for this id. */
  available: boolean;
  /** Whether the model is currently marked as image-generating. */
  supported: boolean;
  /** Whether the Host settings provider accepts writes. */
  writable: boolean;
}

/** Read the image-generation flag of one editable llm-pi-ai model. */
export async function loadModelGenerationCapability(
  api: IApiClient,
  provider: string,
  model: string,
): Promise<ModelGenerationCapability> {
  const settings = valueOf(await api.settings.describe({}));
  const namespace = settings.namespaces.find((entry) => entry.ns === 'llm-pi-ai');
  const location = namespace === undefined ? undefined : locatePiAiModel(namespace, provider, model);
  if (location === undefined) return { available: false, supported: false, writable: settings.writable };
  const row = location.models[location.modelIndex];
  const supported = row.imageGeneration === true;
  return { available: true, supported, writable: settings.writable };
}

/** Write one editable llm-pi-ai model's image-generation flag, preserving sibling rows. */
export async function saveModelGenerationCapability(
  api: IApiClient,
  provider: string,
  model: string,
  supported: boolean,
): Promise<ModelGenerationCapability> {
  const settings = valueOf(await api.settings.describe({}));
  const namespace = settings.namespaces.find((entry) => entry.ns === 'llm-pi-ai');
  const location = namespace === undefined ? undefined : locatePiAiModel(namespace, provider, model);
  if (location === undefined || !settings.writable) {
    throw new AuxiliaryApiError(
      'image-capability-unavailable',
      'dsh-auxiliary: the selected model does not expose an editable llm-pi-ai model row',
    );
  }
  const models = location.models.map((entry, index) => index === location.modelIndex
    ? { ...entry, imageGeneration: supported }
    : entry);
  valueOf(await api.settings.update({
    ns: 'llm-pi-ai',
    patch: { providers: { [provider]: { models } } },
    expectedRevision: location.namespace.revision,
  }));
  return { available: true, supported, writable: true };
}

/**
 * Every pi-ai thinking level a profile may declare, in escalation order.
 * Mirrors `THINKING_LEVELS` in `@deepseek-ai/dsh-llm-pi-ai`.
 */
const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;

/** A model's official reasoning-efforts declaration. */
type ReasoningEfforts =
  | false
  | Readonly<Record<string, string | null>>;

/** Whether a level name is a pi-ai thinking level. */
function isThinkingLevel(value: string): boolean {
  return (THINKING_LEVELS as readonly string[]).includes(value);
}

/**
 * Read the declared thinking levels from a row's official `reasoningEfforts`.
 *
 * Levels come back in pi-ai's escalation order, independent of key order in
 * the profile. `false` (explicit non-reasoning) and `undefined` (inherit the
 * installed catalog) both yield an empty list.
 */
function levelsOfReasoningEfforts(value: unknown): readonly string[] {
  const efforts = recordOf(value);
  if (efforts === undefined) return [];
  return THINKING_LEVELS.filter(level => efforts[level] !== undefined);
}

/** Read the provider-level default reasoning effort of one llm-pi-ai route. */
function providerReasoningDefault(namespace: SettingsNamespaceView, provider: string): string | null {
  const providers = recordOf(recordOf(namespace.user)?.providers);
  const profile = providers === undefined ? undefined : recordOf(providers[provider]);
  return typeof profile?.reasoning === 'string' ? profile.reasoning : null;
}

/**
 * Read one row's declared reasoning levels, migrating the plugin's legacy
 * `thinkingLevels` private field when the official field is absent.
 */
export function readReasoningLevels(row: Readonly<Record<string, unknown>>): readonly string[] {
  const official = levelsOfReasoningEfforts(row.reasoningEfforts);
  if (official.length > 0) return official;
  if (Array.isArray(row.thinkingLevels)) {
    const legacy = row.thinkingLevels.filter((entry): entry is string => typeof entry === 'string' && isThinkingLevel(entry));
    return THINKING_LEVELS.filter(level => legacy.includes(level));
  }
  return [];
}

/**
 * Read one row's full official reasoning config: levels from `reasoningEfforts`
 * (with legacy migration) and the default from the provider-level `reasoning`
 * effort (with legacy migration).
 */
export function readModelThinkingRow(
  namespace: SettingsNamespaceView,
  provider: string,
  row: Readonly<Record<string, unknown>>,
): { levels: readonly string[]; defaultLevel: string | null } {
  const levels = readReasoningLevels(row);
  let defaultLevel = providerReasoningDefault(namespace, provider);
  if (defaultLevel === null && typeof row.defaultThinkingLevel === 'string' && isThinkingLevel(row.defaultThinkingLevel)) {
    defaultLevel = row.defaultThinkingLevel;
  }
  return { levels, defaultLevel };
}

/**
 * Selectable thinking levels and the default level of one editable llm-pi-ai
 * model.
 *
 * The levels are read directly from the model row's OFFICIAL `reasoningEfforts`
 * field (level → same-name wire token, `off` → `null`): pi-ai's model directory
 * advertises reasoning capability — and therefore the conversation's
 * reasoning-effort picker — from that single field, so the plugin's editor is
 * just an authoring surface for it. The default level is the provider-level
 * `reasoning` effort, the official pre-selection for the composer picker.
 *
 * Rows saved by older plugin versions carry the private `thinkingLevels`
 * / `defaultThinkingLevel` fields; they are honoured as a fallback on read and
 * stripped again on write, migrating the stored configuration to the official
 * fields in one save.
 */
export interface ModelThinkingConfig {
  /** Whether the provider has a user-owned llm-pi-ai model row for this id. */
  available: boolean;
  /** Offered thinking levels (`low`, `high`, …), in pi-ai escalation order. */
  levels: readonly string[];
  /** The default level, or null when unset. */
  defaultLevel: string | null;
  /** Whether the Host settings provider accepts writes. */
  writable: boolean;
}

/** Read the official reasoning configuration of one editable llm-pi-ai model. */
export async function loadModelThinkingConfig(
  api: IApiClient,
  provider: string,
  model: string,
): Promise<ModelThinkingConfig> {
  const settings = valueOf(await api.settings.describe({}));
  const namespace = settings.namespaces.find((entry) => entry.ns === 'llm-pi-ai');
  const location = namespace === undefined ? undefined : locatePiAiModel(namespace, provider, model);
  if (location === undefined) return { available: false, levels: [], defaultLevel: null, writable: settings.writable };
  const { levels, defaultLevel } = readModelThinkingRow(location.namespace, provider, location.models[location.modelIndex]);
  return { available: true, levels, defaultLevel, writable: settings.writable };
}

/** Write one model's official reasoning configuration, preserving sibling rows. */
export async function saveModelThinkingConfig(
  api: IApiClient,
  provider: string,
  model: string,
  levels: readonly string[],
  defaultLevel: string | null,
): Promise<ModelThinkingConfig> {
  const settings = valueOf(await api.settings.describe({}));
  const namespace = settings.namespaces.find((entry) => entry.ns === 'llm-pi-ai');
  const location = namespace === undefined ? undefined : locatePiAiModel(namespace, provider, model);
  if (location === undefined || !settings.writable) {
    throw new AuxiliaryApiError(
      'bad-request',
      'dsh-auxiliary: the selected model does not expose an editable llm-pi-ai model row',
    );
  }
  const hasThinking = levels.some((level) => level !== 'off');
  // The OFFICIAL `reasoningEfforts` declaration, unwrapped from the editor's
  // level list: each non-`off` level maps to its same-name wire token, `off`
  // maps to `null` ("supported, send nothing"). Schema rules (pi-ai):
  //  - an empty dict is invalid, so an empty list omits the field (inherit the
  //    installed catalog's capability);
  //  - only `off` is invalid as a dict, so that collapses to `false` (explicit
  //    non-reasoning);
  //  - a real declaration must keep at least one non-`off` level.
  const reasoningEfforts: false | Readonly<Record<string, string | null>> | undefined = hasThinking
    ? Object.fromEntries(
        levels.map((level) => [level, level === 'off' ? null : level]),
      )
    : levels.length > 0
      ? false
      : undefined;
  const models = location.models.map((entry, index) => {
    if (index !== location.modelIndex) return entry;
    const { thinkingLevels: _legacyLevels, defaultThinkingLevel: _legacyDefault, ...rest } = entry;
    return {
      ...rest,
      ...(reasoningEfforts === undefined ? {} : { reasoningEfforts }),
    };
  });
  // The provider-level `reasoning` default: the official pre-selection for the
  // conversation picker (see `describableReasoningLevel`). Only levels the
  // list offers may be defaulted; a null or absent default keeps the current
  // provider value untouched.
  const providerProfile = recordOf(
    recordOf(recordOf(location.namespace.user)?.providers)?.[provider],
  );
  const reasoningDefault = defaultLevel !== null && levels.includes(defaultLevel)
    ? defaultLevel
    : undefined;
  const patch: Record<string, unknown> = {
    ...(providerProfile === undefined ? {} : { ...providerProfile }),
    models,
    ...(reasoningDefault === undefined ? {} : { reasoning: reasoningDefault }),
  };
  valueOf(await api.settings.update({
    ns: 'llm-pi-ai',
    patch: { providers: { [provider]: patch } },
    expectedRevision: location.namespace.revision,
  }));
  return { available: true, levels: [...levels], defaultLevel, writable: true };
}
