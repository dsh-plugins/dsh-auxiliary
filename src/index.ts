/**
 * dsh-auxiliary — vision, image-generation, and compaction auxiliaries for DeepSeek Harness.
 *
 * Exposes the `inspect_image` / `describe_image` tools through an already-configured
 * vision-capable provider/model pair, `generate_image` for auxiliary image generation,
 * reroutes compaction summaries to a dedicated auxiliary pair, and optionally replaces
 * the compaction backend with an explicit compression engine.
 *
 * Title, translation, timeline, and auto-review model selection are now built into
 * DSH 0.4.0-alpha.1 (`@deepseek-ai/dsh-auxiliary-model`).
 *
 * @module dsh-auxiliary
 */
import type { Context } from '@deepseek-ai/cordis';
import { ConfigStore, defaultConfigRoutePrefix, detectProfileDir, mountProtectedConfigBridge } from '@dsh-plugin/dsh-config-api/host';
import { registerConfig, runtimeConfig } from './config-template.js';
import { Config, PLUGIN_ID, PLUGIN_NAME, resolvePluginConfig, type PluginConfig, type ResolvedPluginConfig } from './config.js';
import { registerVisionTool } from './vision-tool.js';
import { registerImageHandoff } from './image-handoff.js';
import { installCompactRouter } from './compact-router.js';
import { installCompressionEngine } from './compress-engine.js';
import { registerImagegenTool } from './imagegen-tool.js';
import { createPatchAPI } from './patch.js';

export { Config, PLUGIN_NAME, resolvePluginConfig } from './config.js';
export { registerVisionTool, type VisionToolOptions } from './vision-tool.js';
export { registerImageHandoff } from './image-handoff.js';
export { installCompactRouter, compactRoute } from './compact-router.js';
export { type CompressEngine, installCompressionEngine } from './compress-engine.js';
export { registerImagegenTool } from './imagegen-tool.js';
export { createPatchAPI, type PatchAPI, type PatchHandle, type PatchOptions } from './patch.js';

/** Cordis plugin name used by loader diagnostics. */
export const name = PLUGIN_NAME;

/** Services required by `inspect_image`, image generation, and compaction routing. */
export const inject = ['llm', 'tools', 'systemPrompt', 'attachments', 'fs', 'credentials'];

/** Cordis plugin entry. */
export async function apply(ctx: Context, config: PluginConfig): Promise<void> {
  const owner = { effect: (fn: () => (() => void) | void) => ctx.effect(() => fn() ?? (() => {})) };
  const patch = createPatchAPI(owner);

  // 在任何 reconcile 之前捕获宿主的原始 resolveModelInfo：image-handoff 启用后
  // 会包装它，给所有纯文本模型虚报图片输入能力；视觉工具的「主模型支持图片时
  // 跳过注入」检查必须看到真实模态，否则会在 handoff 最需要 describe_image 的
  // 会话里反而把它隐藏掉。
  const resolveModelInfo = ctx.llm.resolveModelInfo.bind(ctx.llm);

  const store = new ConfigStore(detectProfileDir(ctx as Parameters<typeof detectProfileDir>[0], { moduleUrl: import.meta.url }));
  ctx.effect(() => () => store.dispose());
  const prefix = defaultConfigRoutePrefix(PLUGIN_ID);
  if (typeof ctx.inject === 'function') {
    (ctx as unknown as { inject(names: string[], cb: (scope: Context) => void): void }).inject(['webServer'], scope => {
      scope.effect(() => mountProtectedConfigBridge(scope as Parameters<typeof mountProtectedConfigBridge>[0], store, prefix));
    });
  } else if ((ctx as { get?(name: string): unknown }).get?.('webServer') !== undefined) {
    ctx.effect(() => mountProtectedConfigBridge(ctx as Parameters<typeof mountProtectedConfigBridge>[0], store, prefix));
  }

  const handle = await registerConfig(store, owner, Config(config));
  let snapshot = runtimeConfig(handle.get().value);
  const current = () => snapshot;
  let lastRaw: PluginConfig | undefined;
  let lastGood: ResolvedPluginConfig | undefined;
  const resolved = (): ResolvedPluginConfig => {
    const raw = current();
    if (raw === lastRaw && lastGood !== undefined) return lastGood;
    try {
      const next = resolvePluginConfig(raw);
      lastRaw = raw;
      lastGood = next;
      return next;
    } catch (error) {
      if (lastGood === undefined) throw error;
      lastRaw = raw;
      ctx.logger.error('dsh-auxiliary: keeping the last good configuration after an invalid configuration');
      ctx.logger.error(error);
      return lastGood;
    }
  };

  let visionToolDisposer: (() => void) | undefined;
  const disposeVisionTool = (): void => {
    const disposer = visionToolDisposer;
    visionToolDisposer = undefined;
    disposer?.();
  };
  const reconcileVisionTool = (): void => {
    if (resolved().tool.enabled) {
      if (visionToolDisposer === undefined) {
        visionToolDisposer = registerVisionTool(ctx, resolved, { resolveModelInfo });
      }
      return;
    }
    disposeVisionTool();
  };

  let handoffDisposer: (() => void) | undefined;
  const disposeHandoff = (): void => {
    const disposer = handoffDisposer;
    handoffDisposer = undefined;
    disposer?.();
  };
  const reconcileHandoff = (): void => {
    const resolvedConfig = resolved();
    if (resolvedConfig.tool.enabled && resolvedConfig.vision.provider !== undefined && resolvedConfig.vision.model !== undefined) {
      if (handoffDisposer === undefined) {
        handoffDisposer = registerImageHandoff(ctx, resolved);
      }
      return;
    }
    disposeHandoff();
  };

  let imagegenToolDisposer: (() => void) | undefined;
  const disposeImagegenTool = (): void => {
    const disposer = imagegenToolDisposer;
    imagegenToolDisposer = undefined;
    disposer?.();
  };
  const reconcileImagegenTool = (): void => {
    const imagegen = resolved().imagegen;
    if (imagegen.enabled && imagegen.provider !== undefined && imagegen.model !== undefined) {
      if (imagegenToolDisposer === undefined) {
        imagegenToolDisposer = registerImagegenTool(ctx, resolved);
      }
      return;
    }
    disposeImagegenTool();
  };

  let compressionEngine: ReturnType<typeof installCompressionEngine>;
  let compressionEngineAuto: boolean | undefined;
  let compressionChange = Promise.resolve();
  let unloading = false;
  const reconcileCompressionEngine = async (): Promise<void> => {
    if (unloading) {
      return;
    }
    const engine = resolved().engine;
    if (engine.enabled) {
      if (compressionEngine !== undefined && compressionEngineAuto !== engine.auto) {
        await compressionEngine.dispose();
        compressionEngine = undefined;
        compressionEngineAuto = undefined;
      }
      if (compressionEngine === undefined) {
        compressionEngine = installCompressionEngine(ctx, resolved);
        compressionEngineAuto = compressionEngine === undefined ? undefined : engine.auto;
      } else {
        compressionEngine.syncConfig?.();
      }
    } else if (compressionEngine !== undefined) {
      await compressionEngine.dispose();
      compressionEngine = undefined;
      compressionEngineAuto = undefined;
    }
  };

  ctx.effect(() => () => {
    unloading = true;
    disposeVisionTool();
    disposeHandoff();
    disposeImagegenTool();
    return compressionChange;
  }, 'dsh-auxiliary: vision tool, handoff, imagegen, and compression lifecycle');

  handle.watch(({ value }) => {
    snapshot = runtimeConfig(value);
    reconcileVisionTool();
    reconcileHandoff();
    reconcileImagegenTool();
    // Cordis 会等待旧引擎的使用方卸载，重新启用时必须等它释放 compaction。
    compressionChange = compressionChange.then(reconcileCompressionEngine).catch(error => ctx.logger.error(error));
  });

  reconcileVisionTool();
  reconcileHandoff();
  reconcileImagegenTool();
  ctx.effect(() => installCompactRouter(ctx, resolved, patch));
  await reconcileCompressionEngine();
}
