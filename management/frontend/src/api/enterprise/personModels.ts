import { enterpriseRequest, EnterpriseError } from './request';

import type { PersonModelView } from './personModelTypes';
export type { PersonModelView } from './personModelTypes';

/** Current effective result, with no provider secrets or other subjects' allow/deny sets. */
export async function getPersonModels(personId: string): Promise<PersonModelView> {
  const view = await enterpriseRequest<PersonModelView>({
    url: `/enterprise/people/${encodeURIComponent(personId)}/models`, method: 'get',
    headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }
  });
  if (!view || view.contractVersion !== 'LITELLM_NATIVE_V1' || view.personId !== personId)
    throw new EnterpriseError('人员模型范围或响应合同已变化，请重新查询', 'MODEL_SCOPE_CHANGED', 409);
  return view;
}
