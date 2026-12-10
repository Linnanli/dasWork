import { enterpriseRequest, EnterpriseError } from '@/api/enterprise/request';
import type { BudgetScope, CurrentBudgetView } from './budgetTypes';
export type { BudgetLayer, BudgetSubjectType, CurrentBudgetView } from './budgetTypes';

/** Only business identity and the current contract travel to this read endpoint. Decimal strings remain strings. */
export async function getCurrentBudget({ subjectType, subjectId }: BudgetScope): Promise<CurrentBudgetView> {
  const view = await enterpriseRequest<CurrentBudgetView>({
    url: '/enterprise/ai/budgets/effective', method: 'get',
    params: { subjectType, subjectId }, headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }
  });
  if (!view || view.contractVersion !== 'LITELLM_NATIVE_V1' || view.cycleMode !== 'CURRENT' ||
      view.scope?.subjectType !== subjectType || view.scope?.subjectId !== subjectId)
    throw new EnterpriseError('预算范围或响应合同已变化，请重新查询', 'BUDGET_SCOPE_CHANGED', 409);
  return view;
}
