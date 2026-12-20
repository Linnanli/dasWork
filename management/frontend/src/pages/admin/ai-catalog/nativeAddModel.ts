import type { Dayjs } from 'dayjs';

interface ModelProvider {
  provider: string;
  litellm_provider: string;
}

export const CUSTOM_MODEL = 'custom';
export const WILDCARD = 'all-wildcard';
export const DEFAULT_PROVIDER = 'Anthropic';

const singleModelProviders = new Set(['Azure', 'OpenAI_Compatible', 'Ollama']);
const separateProviders = new Set(['bedrock_mantle', 'meta_llama']);

export const modelModes = [
  ['chat', 'Chat - /chat/completions'],
  ['completion', 'Completion - /completions'],
  ['embedding', 'Embedding - /embeddings'],
  ['audio_speech', 'Audio Speech - /audio/speech'],
  ['audio_transcription', 'Audio Transcription - /audio/transcriptions'],
  ['image_generation', 'Image Generation - /images/generations'],
  ['image_edit', 'Image Edit - /images/edits'],
  ['video_generation', 'Video Generation - /videos'],
  ['rerank', 'Rerank - /rerank'],
  ['realtime', 'Realtime - /realtime'],
  ['batch', 'Batch - /batch'],
  ['anthropic_messages', 'Anthropic Messages - /v1/messages'],
  ['ocr', 'OCR - /ocr'],
  ['decisions', 'Decisions - /v1/decisions'],
  ['extraction', 'Extraction - /v1/extraction']
].map(([value, label]) => ({ value, label }));

export const tokenPrices = [
  ['input_cost_per_token', '输入价格（每百万 token）'],
  ['output_cost_per_token', '输出价格（每百万 token）'],
  ['cache_read_input_token_cost', '缓存读取价格（每百万 token）'],
  ['cache_creation_input_token_cost', '缓存写入价格（每百万 token）'],
  ['cache_creation_input_token_cost_above_1hr', '一小时缓存写入价格（每百万 token）']
] as const;
type TokenPrice = (typeof tokenPrices)[number][0];

export interface AddModelAdvancedValues extends Partial<Record<TokenPrice, number | null>> {
  customPricing?: boolean;
  pricingModel?: 'per_token' | 'per_second';
  input_cost_per_second?: number | null;
  vector_store_ids?: string[];
  guardrails?: string[];
  tags?: string[];
  use_in_pass_through?: boolean;
  kubernetes_pod_discovery?: boolean;
  cacheControl?: boolean;
  cache_control_injection_points?: Array<{ location: 'message'; role?: string; index?: number }>;
  litellmExtra?: string;
  modelInfo?: string;
  ptuCount?: number;
  ptuRate?: number;
  ptuFrom?: Dayjs | null;
  ptuTo?: Dayjs | null;
}

export interface AddModelValues {
  provider?: string;
  model?: string | string[];
  customModel?: string;
  publicNames?: Record<string, string>;
  mode?: string;
  credential?: string;
  authType?: string;
  authValues?: Record<string, unknown>;
  teamOnly?: boolean;
  teamId?: string;
  accessGroups?: string[];
  advanced?: AddModelAdvancedValues;
}

export function providerModels(provider: ModelProvider, catalog: Record<string, string>) {
  if (singleModelProviders.has(provider.provider)) return [];
  const slug = provider.litellm_provider;
  return Object.entries(catalog)
    .filter(([, value]) => value === slug
      || (!separateProviders.has(value) && (value.startsWith(slug + '_') || value.startsWith(slug + '-'))))
    .map(([model]) => model);
}

export function modelMappings(provider: ModelProvider, values: AddModelValues) {
  const selected = Array.isArray(values.model) ? values.model : values.model ? [values.model] : [];
  if (selected.includes(WILDCARD)) {
    const wildcard = provider.litellm_provider + '/*';
    return [{ key: WILDCARD, publicName: wildcard, upstream: wildcard }];
  }
  return selected.flatMap(key => {
    const name = (key === CUSTOM_MODEL ? values.customModel : key)?.trim();
    if (!name) return [];
    return [{
      key,
      publicName: name,
      upstream: provider.provider === 'Azure' ? 'azure/' + name : name
    }];
  });
}

export function jsonObject(value?: string): Record<string, unknown> {
  if (!value?.trim()) return {};
  const parsed: unknown = JSON.parse(value);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('请输入 JSON 对象');
  return parsed as Record<string, unknown>;
}

export function filled(values: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value != null && value !== ''));
}

function priceParameters(advanced: AddModelAdvancedValues) {
  if (!advanced.customPricing) return {};
  if (advanced.pricingModel === 'per_second')
    return filled({ input_cost_per_second: advanced.input_cost_per_second });
  const prices = Object.fromEntries(tokenPrices.flatMap(([key]) => {
    const rate = advanced[key];
    return rate == null ? [] : [[key, rate / 1_000_000]];
  }));
  prices.cache_read_input_token_cost ??= prices.input_cost_per_token;
  return filled(prices);
}

function utcPickerValue(value?: Dayjs | null) {
  return value ? new Date(`${value.format('YYYY-MM-DDTHH:mm:ss')}Z`).toISOString() : undefined;
}

export function prepareAddModel(
  provider: ModelProvider,
  values: AddModelValues,
  providerParameters: Record<string, unknown>,
  advanced: AddModelAdvancedValues = {}
) {
  const { base_model, ...auth } = filled(providerParameters);
  const params = filled({
    ...auth,
    custom_llm_provider: provider.litellm_provider,
    litellm_credential_name: values.credential,
    vector_store_ids: advanced.vector_store_ids,
    guardrails: advanced.guardrails,
    tags: advanced.tags,
    use_in_pass_through: advanced.use_in_pass_through,
    kubernetes_pod_discovery: advanced.kubernetes_pod_discovery,
    cache_control_injection_points: advanced.cacheControl ? advanced.cache_control_injection_points : undefined,
    ...priceParameters(advanced)
  });
  const extra = jsonObject(advanced.litellmExtra);
  if (values.credential) delete extra.litellm_credential_name;
  const model_info = {
    ...filled({
      mode: values.mode,
      base_model,
      team_id: values.teamOnly ? values.teamId : undefined,
      access_groups: values.accessGroups,
      ptu_count: advanced.ptuCount,
      cost_per_ptu_per_hour: advanced.ptuRate,
      ptu_effective_from: utcPickerValue(advanced.ptuFrom),
      ptu_effective_to: utcPickerValue(advanced.ptuTo)
    }),
    ...jsonObject(advanced.modelInfo)
  };
  return modelMappings(provider, values).map(({ key, publicName, upstream }) => ({
    key,
    input: {
      model_name: (values.publicNames?.[key] ?? publicName).trim(),
      litellm_params: { model: upstream, ...params, ...extra },
      model_info
    }
  }));
}
