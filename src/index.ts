/**
 * dsh-auxiliary — auxiliary models for DeepSeek Harness.
 *
 * Exposes the `inspect_image` tool through an already-configured vision-capable
 * provider/model pair, reroutes compaction summaries to a dedicated auxiliary
 * pair, and optionally replaces the compaction backend with an explicit
 * compression engine.
 *
 * @module dsh-auxiliary
 */
import type { Context } from '@deepseek-ai/cordis';
import { ConfigStore, defaultConfigRoutePrefix, detectProfileDir, mountProtectedConfigBridge } from '@dsh-plugin/dsh-config-api/host';
import { legacySubagentModels, officialModelIntegrations, readDshVersion } from './compat.js';
import { installOfficialTranslationModel } from './translation-router.js';
import { registerConfig, runtimeConfig } from './config-template.js';
import { Config, PLUGIN_ID, PLUGIN_NAME, resolvePluginConfig, type PluginConfig, type ResolvedPluginConfig } from './config.js';
import { registerVisionTool } from './vision-tool.js';
import { registerImageHandoff } from './image-handoff.js';
import { registerApproveRouter } from './approve-router.js';
import { registerSubagentRouter } from './subagent-router.js';
import { installTitleRouter, titleRoute } from './title-router.js';
import { installCompactRouter } from './compact-router.js';
import { installCompressionEngine } from './compress-engine.js';
import { registerImagegenTool } from './imagegen-tool.js';
import { createPatchAPI } from './patch.js';

export { Config, PLUGIN_NAME, resolvePluginConfig } from './config.js';
export { registerVisionTool, type VisionToolOptions } from './vision-tool.js';
export { registerImageHandoff } from './image-handoff.js';
export { registerApproveRouter, isApproveReviewCall } from './approve-router.js';
export { registerSubagentRouter } from './subagent-router.js';
export { installTitleRouter, titleRoute } from './title-router.js';
export { installCompactRouter, compactRoute } from './compact-router.js';
export { CompressEngine, installCompressionEngine } from './compress-engine.js';
export { registerImagegenTool } from './imagegen-tool.js';
export { createPatchAPI, type PatchAPI, type PatchHandle, type PatchOptions } from './patch.js';

/** Cordis plugin name used by loader diagnostics. */
export const name = PLUGIN_NAME;

/** Services required by `inspect_image`, compaction routing, and compression. */
export const inject = ['llm', 'tools', 'systemPrompt', 'attachments', 'fs', 'credentials'];

/** Cordis plugin entry. */
export async function apply(ctx: Context, config: PluginConfig): Promise<void> {
  const dshVersion = readDshVersion(ctx);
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

  const handle = await registerConfig(store, owner, Config(config), dshVersion);
  let snapshot = runtimeConfig(handle.get().value, dshVersion);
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

  let approveRouterDisposer: (() => void) | undefined;
  const disposeApproveRouter = (): void => {
    const disposer = approveRouterDisposer;
    approveRouterDisposer = undefined;
    disposer?.();
  };
  const reconcileApproveRouter = (): void => {
    const approve = resolved().approve;
    if (approve.enabled && approve.provider !== undefined && approve.model !== undefined) {
      if (approveRouterDisposer === undefined) {
        approveRouterDisposer = registerApproveRouter(ctx, resolved, officialModelIntegrations(dshVersion).autoReview ? 'official' : 'legacy');
      }
      return;
    }
    disposeApproveRouter();
  };

  let subagentRouterDisposer: (() => void) | undefined;
  const disposeSubagentRouter = (): void => {
    const disposer = subagentRouterDisposer;
    subagentRouterDisposer = undefined;
    disposer?.();
  };
  const reconcileSubagentRouter = (): void => {
    const subagent = resolved().subagent;
    if (legacySubagentModels(dshVersion) && subagent.enabled && subagent.provider !== undefined && subagent.model !== undefined) {
      if (subagentRouterDisposer === undefined) {
        subagentRouterDisposer = registerSubagentRouter(ctx, resolved);
      }
      return;
    }
    disposeSubagentRouter();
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

  // The title router mirrors the compaction router: always installed, but a
  // pure pass-through until a complete route is configured.
  const disposeTitleRouter = installTitleRouter(ctx, resolved);

  ctx.effect(() => () => {
    unloading = true;
    disposeVisionTool();
    disposeHandoff();
    disposeApproveRouter();
    disposeSubagentRouter();
    disposeImagegenTool();
    disposeTitleRouter();
    return compressionChange;
  }, 'dsh-auxiliary: vision tool, handoff, and approval-router lifecycle');

  handle.watch(({ value }) => {
    snapshot = runtimeConfig(value, dshVersion);
    reconcileVisionTool();
    reconcileHandoff();
    reconcileApproveRouter();
    reconcileSubagentRouter();
    reconcileImagegenTool();
    // Cordis 会等待旧引擎的使用方卸载，重新启用时必须等它释放 compaction。
    compressionChange = compressionChange.then(reconcileCompressionEngine).catch(error => ctx.logger.error(error));
  });

  if (officialModelIntegrations(dshVersion).translation) {
    ctx.inject(['translator'], scope => {
      const translator = scope.get('translator');
      scope.effect(() => installOfficialTranslationModel(translator, patch, () => resolved().translation));
    });
  }

  reconcileVisionTool();
  reconcileHandoff();
  reconcileApproveRouter();
  reconcileSubagentRouter();
  reconcileImagegenTool();
  ctx.effect(() => installCompactRouter(ctx, resolved, patch));
  await reconcileCompressionEngine();
}
