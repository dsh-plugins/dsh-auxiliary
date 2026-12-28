/**
 * dsh-auxiliary 的 dsh 符号接入点。
 *
 * 本插件的宿主半区有多个文件需要 dsh 的**模块级**导出（`defineTool`、
 * `ToolArgsError`、`deadline`、`credentialRef`、`delegationDepthOf`、
 * `BasicCompactionEngine`、`BlockAssembler`、`createUserMessage`）。这些都不是
 * cordis 服务方法，`ctx.get(...)` 拿不到。
 *
 * 解法：本模块直接导入这些官方包作为默认门面，同时保留 {@link setDshFacade} 供测试
 * 隔离覆写；其余文件一律经 {@link dsh} / {@link llm} 取用。
 *
 * 唯一无法走门面的是**模块求值期**就需要的值。本插件只有两处，都已就地解决：
 *   - `MAX_TIMER_DELAY_MS`（config.ts 的 schema 上界）→ 见 {@link MAX_TIMER_DELAY_MS}；
 *   - `settingsNamespace('llm-pi-ai')`（imagegen-tool.ts 顶层）→ dsh 的实现是
 *     纯校验 + 原样返回（只在类型层加品牌），因此顶层直接用裸字符串等价。
 *
 * @module dsh-auxiliary/dsh
 */

/**
 * dsh 包的**类型**（不是值）。
 *
 * `import type` 在编译期被完全擦除，不进运行时 import 图，因此与「零
 * @deepseek-ai 运行时导入」并不冲突。这样做是必要的：门面若把签名放宽成
 * `<T>(d: T) => T`，`defineTool({ execute(args, exec) {...} })` 里的 `args`/`exec`
 * 就失去上下文类型而变成隐式 any。
 *
 * 原则：**门面负责运行时解耦，`import type` 负责编译期保真**，两者同时用。
 */
import * as DshTools from '@deepseek-ai/dsh-tools';
import * as DshTimeout from '@deepseek-ai/dsh-timeout';
import * as DshCredentials from '@deepseek-ai/dsh-credentials';
import * as DshSubagent from '@deepseek-ai/dsh-subagent';
import * as DshLlm from '@deepseek-ai/dsh-llm';
import type {} from '@deepseek-ai/dsh-llm/types';
import { BasicCompactionEngine } from '@deepseek-ai/dsh-compaction-basic';

declare module '@deepseek-ai/dsh-llm/types' {
  interface MessageSourceMap {
    'dsh-auxiliary': { kind: 'dsh-auxiliary' };
  }
}

/** 宿主门面里本插件用到的部分，签名与 dsh 本体一致。 */
export interface DshSymbols {
  tools: {
    defineTool: typeof DshTools.defineTool;
    readonly ToolArgsError: typeof DshTools.ToolArgsError;
  };
  timeout: {
    deadline: typeof DshTimeout.deadline;
  };
  credentials: {
    credentialRef: typeof DshCredentials.credentialRef;
  };
  subagent: {
    delegationDepthOf: typeof DshSubagent.delegationDepthOf;
  };
  compaction: {
    /** 压缩引擎使用当前宿主版本声明的服务依赖。 */
    readonly BasicCompactionEngine: (new (...args: any[]) => any) & Pick<typeof BasicCompactionEngine, 'inject'>;
  };
  llm: {
    readonly BlockAssembler: typeof DshLlm.BlockAssembler;
  };
}

/** `llm` 门面里本插件用到的部分。 */
export interface LlmHelpers {
  createUserMessage: typeof DshLlm.createUserMessage;
  deepFreeze?: <T>(value: T) => T;
}

/** 本插件依赖的两个门面（运行时默认使用直连导入，也可由测试覆写）。 */
export interface DshFacade {
  dsh: DshSymbols;
  llm: LlmHelpers;
}

const defaultFacade: DshFacade = {
  dsh: {
    tools: {
      defineTool: DshTools.defineTool,
      ToolArgsError: DshTools.ToolArgsError,
    },
    timeout: {
      deadline: DshTimeout.deadline,
    },
    credentials: {
      credentialRef: DshCredentials.credentialRef,
    },
    subagent: {
      delegationDepthOf: DshSubagent.delegationDepthOf,
    },
    compaction: {
      BasicCompactionEngine,
    },
    llm: {
      BlockAssembler: DshLlm.BlockAssembler,
    },
  },
  llm: {
    createUserMessage: DshLlm.createUserMessage,
    deepFreeze: localDeepFreeze,
  },
};

let facade: DshFacade | undefined;

/**
 * 覆盖模块门面（测试隔离用；生产环境直接回退到内置直连导入）。
 */
export function setDshFacade(value: DshFacade): void {
  facade = value;
}

/** 清除注入（插件卸载 / 测试隔离用）。 */
export function clearDshFacade(): void {
  facade = undefined;
}

/** dsh 的模块级符号。 */
export function dsh(): DshSymbols {
  return (facade ?? defaultFacade).dsh;
}

/** dsh 的 LLM 消息构造 helper。 */
export function llm(): LlmHelpers {
  return (facade ?? defaultFacade).llm;
}

/**
 * Node 的 `setTimeout` 上限（2^31 - 1）。
 *
 * `config.ts` 在**模块求值期**就要用它做 schema 上界，那时门面还不存在。这个值
 * 是平台常量而非 dsh 版本相关值（dsh 的 `MAX_TIMER_DELAY_MS` 就等于它），所以就地
 * 定义是等价且安全的，而不是猜测。
 */
export const MAX_TIMER_DELAY_MS = 2147483647;

/**
 * 递归冻结。
 *
 * `resolvePluginConfig` 是导出的纯函数（既作为 `installSection` 的 `validate`，
 * 也被测试直接调用），也可在门面覆写可用时走自定义实现，否则直接用 dsh 自己的 `deepFreeze`
 * 或本地递归冻结兜底。
 */
export function deepFreeze<T>(value: T): T {
  const fn = facade?.llm?.deepFreeze ?? localDeepFreeze;
  return fn(value);
}

/** 本地递归冻结：对象与数组逐层 Object.freeze，其余原样返回。 */
function localDeepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (typeof AbortSignal !== 'undefined' && value instanceof AbortSignal) return value;
  if (Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const key of Object.keys(value as Record<string, unknown>)) {
    localDeepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}
