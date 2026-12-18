import * as React from 'react';
import {
  ModelSelect,
  type ConfigDialogOptions,
  type ConfigDialogProps,
  type ConfigModelList,
  type ConfigModelValue,
} from '@dsh-plugin/dsh-config-api/client';
import { createApiClient, type ClientApiContext } from './api.js';

export type ConfigDialogDefinition<T = ConfigModelValue | null> = Omit<ConfigDialogOptions<T>, 'configId'> & {
  configId?: string;
};

/** 翻译模型沿用宿主的提供商目录，推理设置由翻译调用统一处理。 */
export function createTranslationModelDialog(
  ctx: ClientApiContext,
): ConfigDialogDefinition<ConfigModelValue | null> {
  const api = createApiClient(ctx);
  const loadModels = async (signal: AbortSignal): Promise<ConfigModelList> => {
    signal.throwIfAborted();
    const response = await api.llm.models({});
    signal.throwIfAborted();
    if (!response.result.ok) {
      throw new Error(response.result.error.message);
    }
    return {
      groups: response.result.value.groups
        .map((group) => ({
          ...group,
          models: group.models.map((model) => ({
            id: model.id,
            name: model.name,
            description: model.description
          }))
        })),
      failures: response.result.value.failures
    };
  };
  const Editor = ({
    value,
    setValue,
    saving,
    errors
  }: ConfigDialogProps<ConfigModelValue | null>) => (
    <ModelSelect
      value={value}
      onChange={setValue}
      loadModels={loadModels}
      disabled={saving}
      invalid={Boolean(errors['translation.selection'])}
      label="翻译模型"
    />
  );
  return {
    id: 'translation-model',
    configId: 'dsh-auxiliary',
    field: ['translation', 'selection'],
    title: '选择翻译模型',
    component: Editor,
  };
}
