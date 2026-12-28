import { defineConfig, validateValues, type ConfigAPI, type ConfigField, type ConfigModelValue } from '@dsh-plugin/dsh-config-api/host';
import {
  Config,
  DEFAULT_COMPRESS_PROMPT,
  DEFAULT_ENGINE_HEADROOM_TOKENS,
  DEFAULT_ENGINE_MAX_PRESSURE_FAILURES,
  DEFAULT_ENGINE_MAX_TOKENS,
  DEFAULT_ENGINE_QUOTE_RATIO,
  DEFAULT_ENGINE_QUOTE_TOKENS,
  PLUGIN_ID,
  PLUGIN_NAME,
  type PluginConfig,
} from './config.js';

const routeKeys = ['vision', 'compact', 'imagegen'] as const;
type RouteKey = typeof routeKeys[number];

/** 配置表单保存完整模型选择，运行时仍使用各功能原有的路由结构。 */
export type FormConfig = Omit<PluginConfig, RouteKey> & {
  [Key in RouteKey]: Omit<PluginConfig[Key], 'provider' | 'model' | 'reasoningEffort'> & { selection: ConfigModelValue | null };
};

function selectionOf(route: { provider?: string; model?: string; reasoningEffort?: string }): ConfigModelValue | null {
  if (!route.provider && !route.model) { return null; }
  if (!route.provider || !route.model) { throw new Error('辅助模型的提供商与模型必须同时配置'); }
  return { provider: route.provider, model: route.model, ...(route.reasoningEffort ? { reasoningEffort: route.reasoningEffort } : {}) };
}

/** 将表单中的选择转换为功能调用使用的模型路由。 */
export function runtimeConfig(value: FormConfig): PluginConfig {
  const config: any = { ...value };
  for (const key of routeKeys) {
    const route = value[key];
    const { selection, ...options } = route ?? { enabled: false, selection: null };
    config[key] = { ...options, provider: selection?.provider ?? '', model: selection?.model ?? '',
      ...(selection?.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}) };
  }
  return Config(config);
}

/** 为视觉、生图与压缩功能声明模型选择器及其他配置字段（标题、翻译、时间线与自动审查请使用 DSH 官方辅助模型设置）。 */
export function createConfigTemplate(base: PluginConfig) {
  const route = (enabled = true): ConfigField[] => [
    ...(enabled ? [{ type: 'boolean' as const, key: 'enabled', label: '启用', default: false }] : []),
    { type: 'model', key: 'selection', label: '模型', default: null },
  ];
  const object = (key: string, label: string, fields: ConfigField[]): ConfigField => ({ type: 'object', key, label, fields: fields.map(field => {
    const value = field.key === 'selection'
      ? selectionOf((base as any)[key])
      : (base as any)[key]?.[field.key!];
    return value === undefined ? field : { ...field, default: value };
  }) });
  return defineConfig({ id: PLUGIN_ID, packageName: PLUGIN_NAME, title: '辅助模型', description: '配置视觉理解、图片生成与上下文压缩；标题、翻译、时间线与自动审查已由 DSH 0.4.0-alpha.1 官方辅助模型设置接管。', fields: [
    object('vision', '视觉模型', [...route(false),
      { type: 'number', key: 'maxTokens', label: '输出上限', default: 4096, min: 1 },
      { type: 'boolean', key: 'handoff', label: '图片转交', default: true },
      { type: 'boolean', key: 'skipWhenMainModelSupportsImage', label: '视觉主模型跳过', default: false },
    ]),
    object('tool', '视觉工具', [
      { type: 'boolean', key: 'enabled', label: '启用', default: true },
      { type: 'number', key: 'maxImageBytes', label: '图片大小上限', default: 10485760, min: 1 },
      { type: 'number', key: 'timeoutMs', label: '超时（毫秒）', default: 120000, min: 1, max: 2147483647 },
    ]),
    object('compact', '压缩模型', route()),
    object('imagegen', '图片生成模型', route()),
    object('engine', '压缩引擎', [
      { type: 'boolean', key: 'enabled', label: '启用', default: false },
      { type: 'number', key: 'thresholdRatio', label: '触发比例', default: 0.9, min: 0.01, max: 0.99 },
      {
        type: 'number',
        key: 'headroomTokens',
        label: '预留余量（Tokens）',
        default: DEFAULT_ENGINE_HEADROOM_TOKENS,
        min: 0,
        description: '压缩阈值除受触发比例限制外，还会受「上下文窗口 − 预留余量」封顶（不再重复扣减输出预留）；默认 32768，中小窗口模型可调低（如 16384 或 8192，0 表示不额外扣减）。',
      },
      { type: 'boolean', key: 'retainTail', label: '保留尾部原消息', default: false, description: '开启后在摘要检查点后逐字保留最近消息；关闭时以文本形式引用最近对话。' },
      { type: 'number', key: 'retainRatio', label: '保留比例', default: 0.16, min: 0.01, max: 0.99, description: '仅在开启「保留尾部原消息」时生效，且必须小于触发比例。' },
      { type: 'number', key: 'quoteRatio', label: '引用对话比例', default: DEFAULT_ENGINE_QUOTE_RATIO, min: 0.01, max: 0.99, description: '未开启「保留尾部原消息」时，引用最近对话占窗口预算的比例上限。' },
      { type: 'number', key: 'quoteTokens', label: '引用对话上限（Tokens）', default: DEFAULT_ENGINE_QUOTE_TOKENS, min: 0, description: '未开启「保留尾部原消息」时，引用最近对话的绝对上限（0 表示不引用）。' },
      { type: 'number', key: 'maxTokens', label: '输出上限', default: DEFAULT_ENGINE_MAX_TOKENS, min: 1 },
      { type: 'number', key: 'maxPressureFailures', label: '连续失败暂停次数', default: DEFAULT_ENGINE_MAX_PRESSURE_FAILURES, min: 1 },
      { type: 'number', key: 'maxOverflowRetries', label: '溢出重试', default: 1, min: 0 },
      { type: 'boolean', key: 'auto', label: '自动压缩', default: true },
      { type: 'textarea', key: 'compressPrompt', label: '压缩指令', default: DEFAULT_COMPRESS_PROMPT },
    ]),
  ] });
}

/** 读取旧的提供商与模型字段，迁移后只保存模型选择器使用的 selection；官方已接管的旧字段会被自动忽略。 */
export async function registerConfig(api: Pick<ConfigAPI, 'register'>, owner: { effect(fn: () => (() => void) | void): unknown }, base: PluginConfig) {
  const template = createConfigTemplate(base);
  const legacyFields: ConfigField[] = ['provider', 'model', 'reasoningEffort'].map(key => ({
    type: 'text', key, label: key, default: '', visibleWhen: { path: ['tool', 'enabled'], equals: null },
  }));
  const reader = await api.register<any>(owner, { ...template, fields: template.fields.map(field => {
    if (field.type !== 'object' || !field.fields?.some(child => child.type === 'model')) { return field; }
    return { ...field, fields: [
      ...field.fields.map(child => child.type === 'model' ? { ...child, default: null } : child),
      ...legacyFields,
    ] };
  }) });
  let snapshot;
  try { snapshot = reader.get(); } finally { reader.dispose(); }
  const migrated: Record<string, any> = {};
  for (const key of routeKeys) {
    const route = snapshot.value[key];
    if (!route?.provider && !route?.model && !route?.reasoningEffort) { continue; }
    if (!route.provider || !route.model) { throw new Error('辅助模型的提供商与模型必须同时配置'); }
    route.selection ??= selectionOf(route);
    migrated[key] = route;
  }
  const handle = await api.register<FormConfig>(owner, template);
  if (Object.keys(migrated).length > 0) {
    try {
      const value = validateValues(template.fields, { ...handle.get().value, ...migrated }) as unknown as FormConfig;
      runtimeConfig(value);
      await handle.update(value, snapshot.revision);
    } catch (error) { handle.dispose(); throw error; }
  }
  return handle;
}
