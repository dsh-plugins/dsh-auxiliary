/**
 * Browser-half copy dictionaries for the dsh-auxiliary settings section.
 * zh is the key source, en mirrors every key (bilingual balance enforced at
 * registration). @module dsh-auxiliary/client/locales
 */

export const zh = {
  /** Settings nav label. */
  nav: '辅助模型',
  providerCompaction: '压缩引擎',
  providerCompactionDsh: '原始 DSH 压缩',
  providerCompactionKimi: 'Kimi Code 压缩策略',
  providerCompactionRemote: '远程压缩 V2',
  providerOptionSaveFailed: '提供方的附加设置未保存。',
  /** Intro explaining the independent feature cards. */
  intro: '分别配置视觉理解、图片生成与上下文压缩；标题、翻译、时间线与自动审查请使用 DSH 官方辅助模型设置。',
  /** Loading state. */
  loading: '加载中…',
  /** Load/save failure prefix. */
  error: '失败：',
  /** The plugin namespace cannot be saved through the current settings seam. */
  settingsUnavailable: '当前无法访问此插件的设置，不能保存选择。',
  /** The Host settings provider is read-only. */
  settingsReadOnly: '当前设置为只读，不能保存选择。',
  /** One or more providers failed to return a model catalog. */
  catalogFailure: '以下提供商的模型目录加载失败：',
  /** No active provider group has a catalog model. */
  noProvider: '当前没有可用模型。请先在「模型」页添加并启用提供商，再回到这里选择；已保存但暂不可用的路由不会被自动替换。',
  /** Vision feature card heading. */
  visionTitle: '视觉理解',
  /** Vision feature card explanation. */
  visionDescription: '控制 `inspect_image` 工具及其视觉模型。开启但尚未选择模型仍是合法配置；调用工具时会明确提示缺少视觉路由。',
  /** Vision feature switch label. */
  visionToggle: '启用 inspect_image',
  /** Vision picker label. */
  visionPickerLabel: '视觉模型（需支持图片输入）',
  /** Image handoff switch label. */
  visionHandoff: '主模型不支持图片时，聊天图片以引用形式发送，由 describe_image 转交视觉模型获取内容',
  /** Skip-injection switch label. */
  visionSkipWhenImageCapable: '主模型支持图片输入时，不向该会话注入 inspect_image/describe_image 工具和对应提示词',
  /** Shown while a changed model-catalog mark waits for the provider card's Apply. */
  imageCapabilityPending: '保存提供方设置后生效。',
  /** Shown on a newly added model row before a model id has been typed. */
  imageCapabilityNeedsModelId: '填写模型 ID 后可标记图片生成能力。',
  /** Injected model-catalog checkbox label for image generation. */
  imageGenToggle: '允许图片生成',
  /** Injected model-catalog checkbox explanation for image generation. */
  imageGenDescription: '标记该模型可生成图片，供辅助生图功能选择模型。',
  /** Loading state of an injected image-generation checkbox. */
  imageGenLoading: '正在读取图片生成声明…',
  /** Notice on model rows that can never carry the capability marks (non-pi-ai adapters). */
  imageCapabilityUnsupported: '此适配器不支持图片生成能力标记，仅用户配置的 llm-pi-ai 模型支持。',
  /** Notice on pi-ai catalog rows that are not yet saved into the user section. */
  imageCapabilitySaveFirst: '保存该模型为自定义模型后即可标记图片生成能力。',
  /** Auxiliary image-generation feature card heading. */
  imagegenTitle: '生图辅助模型',
  /** Auxiliary image-generation feature card explanation. */
  imagegenDescription: '为辅助生图功能选择独立的模型路由，仅显示在模型设置页标记为「允许图片生成」的模型。',
  /** Auxiliary image-generation feature switch label. */
  imagegenToggle: '启用生图辅助模型',
  /** Auxiliary image-generation picker label. */
  imagegenPickerLabel: '生图模型',
  /** Auxiliary image-generation route explanation. */
  imagegenUsage: '开启后，辅助生图功能使用所选模型。选择器只列出在「设置 → 模型 → 提供商 → 自定义设置 → 模型目录」中勾选「允许图片生成」的模型。',
  /** Shown when no model is marked for image generation yet. */
  imagegenNoModels: '尚未标记任何生图模型：请先在「设置 → 模型 → 提供商 → 自定义设置 → 模型目录」中勾选「允许图片生成」。',
  /** Exact distinction between route selection and model capabilities. */
  visionUsage: '此路线供 inspect_image 与 describe_image 使用：前者读取 Host 上的本地图片，后者读取聊天中附加的图片（主模型不支持图片时以 [image: …] 引用呈现，主模型会主动调用 describe_image 获取内容并注入上下文）。图片输入能力请在「设置 → 模型 → 提供商 → 自定义设置 → 模型目录」中按模型声明；主聊天选择同一模型时也会使用该声明。',
  /** Compaction feature card heading. */
  compactTitle: '上下文压缩',
  /** Compaction feature card explanation. */
  compactDescription: '控制 `purpose: compaction` 摘要调用是否改用独立的 compact 模型路由。',
  /** Compaction feature switch label. */
  compactToggle: '启用压缩辅助路由',
  /** Compaction picker label. */
  compactPickerLabel: '压缩模型',
  /** Engine reuse explanation. */
  compactUsage: '开启但没有完整 provider/model route 时保持现有 pass-through 行为。`engine` 没有第三个模型选择器；启用压缩引擎时，它复用这里的 compact 路由。',
  /** Compaction threshold slider label. */
  compactThresholdLabel: '压缩阈值',
  /** Compaction threshold behavior note. */
  compactThresholdHint: '上下文使用率达到该阈值后触发压缩。保存后会启用压缩引擎；若已加载默认压缩插件，需要先移除它，该引擎才会接管压缩。',
  /** Model picker trigger placeholder. */
  pickerPlaceholder: '选择提供商和模型',
  /** Model picker empty state. */
  pickerEmpty: '当前没有可选择的模型。',
  /** Stale saved route notice. */
  pickerUnavailable: '已保存的路由当前不可用',
  /** Model picker accessible list label. */
  pickerListLabel: '按提供商分组的模型列表',
  /** Save button. */
  save: '保存',
  /** In-progress save label. */
  saving: '保存中…',
  /** Saved confirmation. */
  saved: '已保存',
  /** Structured settings conflict message. */
  settingsConflict: '设置已被其他窗口或进程修改。当前草稿已保留，请重新保存以应用它。',
  /** Local half-route validation message. */
  routeIncomplete: '提供商和模型必须同时选择，或同时留空。',
};

/** Keys of the dsh-auxiliary surface copy. */
export type AuxiliaryKey = keyof typeof zh;

export const en: Record<AuxiliaryKey, string> = {
  nav: 'Auxiliary Models',
  providerCompaction: 'Compaction engine',
  providerCompactionDsh: 'Original DSH compaction',
  providerCompactionKimi: 'Kimi Code compaction strategy',
  providerCompactionRemote: 'Remote compaction V2',
  providerOptionSaveFailed: 'Additional provider settings were not saved.',
  intro: 'Configure vision understanding, image generation, and context compaction independently. Use DSH\'s official Auxiliary Models settings for title, translation, timeline, and auto-review.',
  loading: 'Loading…',
  error: 'Failed:',
  settingsUnavailable: 'This plugin’s settings are unavailable, so the selection cannot be saved.',
  settingsReadOnly: 'Settings are read-only, so the selection cannot be saved.',
  catalogFailure: 'Model catalog lookup failed for:',
  noProvider: 'No models are currently available. Add and enable a provider on the Models page first; a saved route that is temporarily unavailable is never replaced automatically.',
  visionTitle: 'Vision understanding',
  visionDescription: 'Controls the `inspect_image` tool and its vision model. Enabling it without a selected model remains valid; a tool call reports that the vision route is missing.',
  visionToggle: 'Enable inspect_image',
  visionPickerLabel: 'Vision model (must support image input)',
  visionHandoff: 'When the main model is text-only, chat images are sent as references and describe_image hands them to the vision model for their content',
  visionSkipWhenImageCapable: 'When the main model supports image input, do not inject the inspect_image/describe_image tools or their prompt guidance into that session',
  imageCapabilityPending: 'Applies after you save the provider settings.',
  imageCapabilityNeedsModelId: 'Enter a model ID to mark image-generation capabilities.',
  imageGenToggle: 'Allow image generation',
  imageGenDescription: 'Marks the model as able to generate images, for auxiliary image-generation features to pick from.',
  imageGenLoading: 'Reading the image-generation declaration…',
  imageCapabilityUnsupported: 'This adapter does not support image-generation capability marks; only user-configured llm-pi-ai models can be marked.',
  imageCapabilitySaveFirst: 'Save this model as a custom model to mark image-generation capabilities.',
  imagegenTitle: 'Image-generation model',
  imagegenDescription: 'Pick a dedicated model route for auxiliary image generation; only models marked "Allow image generation" on the Models page are offered.',
  imagegenToggle: 'Enable auxiliary image generation',
  imagegenPickerLabel: 'Image-generation model',
  imagegenUsage: 'When enabled, auxiliary image-generation work uses the selected model. The picker only lists models marked "Allow image generation" under Settings → Models → Provider → Customized settings → Models.',
  imagegenNoModels: 'No image-generation model marked yet: check "Allow image generation" under Settings → Models → Provider → Customized settings → Models first.',
  visionUsage: 'This route serves inspect_image and describe_image: the former reads local images on the Host, the latter reads images attached to the chat (when the main model is text-only they appear as [image: …] references, and the main model calls describe_image to fetch their content into the context). Declare image input per model under Settings → Models → Provider → Customized settings → Models; main chat uses the same declaration when that model is selected.',
  compactTitle: 'Context compaction',
  compactDescription: 'Controls whether `purpose: compaction` summaries use the independent compact model route.',
  compactToggle: 'Enable auxiliary compaction route',
  compactPickerLabel: 'Compaction model',
  compactUsage: 'An enabled feature without a complete provider/model route keeps the existing pass-through behavior. `engine` has no third model picker; when enabled, the compression engine reuses this compact route.',
  compactThresholdLabel: 'Compaction threshold',
  compactThresholdHint: 'Compaction triggers when context usage reaches this threshold. Saving enables the auxiliary compression engine; if the default compaction plugin is loaded, remove it first so this engine takes over.',
  pickerPlaceholder: 'Choose a provider and model',
  pickerEmpty: 'No selectable models are available.',
  pickerUnavailable: 'Saved route is currently unavailable',
  pickerListLabel: 'Models grouped by provider',
  save: 'Save',
  saving: 'Saving…',
  saved: 'Saved',
  settingsConflict: 'Settings changed in another window or process. Your draft was kept; save again to apply it.',
  routeIncomplete: 'Provider and model must both be selected, or both be left empty.',
};
