/** Official model editors supersede these enhancements at the named releases. */
export function legacyModelEditors(version?: string): { inputTypes: boolean; reasoningLevels: boolean } {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(version ?? '');
  if (!match) return { inputTypes: false, reasoningLevels: false };
  const before = (minor: number, patch: number, rc: number): boolean => {
    const core = [+match[1], +match[2], +match[3]], target = [0, minor, patch];
    for (let i = 0; i < 3; i++) if (core[i] !== target[i]) return core[i] < target[i];
    if (!match[4]) return false;
    const [kind, number] = match[4].split('.');
    return kind === 'alpha' || kind === 'beta' || kind === 'rc' && Number(number) < rc;
  };
  return { inputTypes: before(1, 7, 1), reasoningLevels: before(2, 1, 1) };
}

/** 旧子智能体路由只在宿主尚未提供模型授权时启用，避免覆盖原生选择。 */
export function legacySubagentModels(version?: string): boolean {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(version ?? '');
  if (!match) { return false; }
  const current = [+match[1], +match[2], +match[3]], target = [0, 1, 2];
  for (let index = 0; index < 3; index++) {
    if (current[index] !== target[index]) { return current[index] < target[index]; }
  }
  const [kind, number] = match[4]?.split('.') ?? [];
  return kind === 'alpha' && /^(0|[1-9]\d*)$/.test(number ?? '') && Number(number) < 2;
}

/** The two official integrations are enabled from these releases, inclusive. */
export function officialModelIntegrations(version?: string): { autoReview: boolean; translation: boolean } {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(version ?? '');
  if (!match) return { autoReview: false, translation: false };
  const atLeast = (minor: number, patch: number, rc: number): boolean => {
    const current = [+match[1], +match[2], +match[3]], target = [0, minor, patch];
    for (let i=0; i<3; i++) if (current[i] !== target[i]) return current[i] > target[i];
    if (!match[4]) return true;
    const [kind, number] = match[4].split('.');
    return kind === 'rc' && Number(number) >= rc;
  };
  return { autoReview: atLeast(1, 7, 2), translation: atLeast(2, 1, 1) };
}

/**
 * 读取宿主 DSH 版本号而不触发 Cordis 4 的 strict-inject 属性代理校验。
 */
export function readDshVersion(ctx: unknown, fallback = '0.3.0-rc.3'): string {
  if (!ctx || typeof ctx !== 'object') return fallback;
  const record = ctx as { get?(name: string): unknown; dshVersion?: unknown };
  const fromService = typeof record.get === 'function' ? record.get('dshVersion') : undefined;
  if (typeof fromService === 'string' && fromService.length > 0) return fromService;
  if (Object.prototype.hasOwnProperty.call(record, 'dshVersion')) {
    const own = record.dshVersion;
    if (typeof own === 'string' && own.length > 0) return own;
  }
  return fallback;
}
