import { expect, test } from '@playwright/test';
import dayjs from 'dayjs';
import { CUSTOM_MODEL, WILDCARD, jsonObject, prepareAddModel, providerModels } from '../../src/pages/admin/ai-catalog/nativeAddModel.js';

const provider = { provider: 'Deepseek', litellm_provider: 'deepseek' };

test('模型候选、别名和自定义模型保持各自的上游及原生提交顺序', () => {
  const catalog = {
    'deepseek/deepseek-chat': 'deepseek',
    'deepseek/deepseek-reasoner': 'deepseek',
    'openai/gpt-4o': 'openai'
  };
  const models = providerModels(provider, catalog);
  expect(models).toEqual(['deepseek/deepseek-chat', 'deepseek/deepseek-reasoner']);
  const deployments = prepareAddModel(provider, {
    model: [models[0], CUSTOM_MODEL, models[1]],
    customModel: 'deepseek/another-model',
    publicNames: { [models[0]]: 'chat', [CUSTOM_MODEL]: 'custom-name' }
  }, { api_key: 'fixture-only' });
  expect(deployments.map(({ input }) => [input.model_name, input.litellm_params.model])).toEqual([
    ['chat', 'deepseek/deepseek-chat'],
    ['custom-name', 'deepseek/another-model'],
    ['deepseek/deepseek-reasoner', 'deepseek/deepseek-reasoner']
  ]);
  expect(prepareAddModel(provider, { model: [models[0], WILDCARD] }, {}).map(({ input }) => input.model_name))
    .toEqual(['deepseek/*']);
});

test('Azure 部署名、表单凭证、明确零价和 UTC 时段传给各自的原生字段', () => {
  const azure = { ...provider, provider: 'Azure', litellm_provider: 'azure' };
  const [{ input }] = prepareAddModel(azure, {
    model: 'deployment-name', credential: 'stored-key', mode: 'embedding', teamOnly: true,
    teamId: 'team-1', accessGroups: ['allowed-models']
  }, { base_model: 'text-embedding-3-small' }, {
    customPricing: true,
    input_cost_per_token: 0,
    output_cost_per_token: 2,
    ptuFrom: dayjs('2026-12-08T09:30:00'),
    litellmExtra: '{"rpm":20,"litellm_credential_name":"do-not-override"}'
  });
  expect(input).toEqual({
    model_name: 'deployment-name',
    litellm_params: {
      model: 'azure/deployment-name', custom_llm_provider: 'azure', litellm_credential_name: 'stored-key',
      input_cost_per_token: 0, cache_read_input_token_cost: 0, output_cost_per_token: 0.000002, rpm: 20
    },
    model_info: {
      mode: 'embedding', base_model: 'text-embedding-3-small', team_id: 'team-1', access_groups: ['allowed-models'],
      ptu_effective_from: '2026-12-08T09:30:00.000Z'
    }
  });
  expect(() => jsonObject('[]')).toThrow('请输入 JSON 对象');
});
