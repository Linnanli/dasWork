import { enterpriseRequest, EnterpriseError } from './request';
import { validUsageRange } from './usage';
import type { UsageRange } from './usageTypes';
import type { NativeUsageGrouping } from './nativeUsageCsvTypes';

/** Readonly export: each explicit retry queries native data again; no snapshot or management-write recovery. */
export async function exportNativeUsageCsv(range: UsageRange, grouping: NativeUsageGrouping) {
  if (!validUsageRange(range) || !['daily', 'daily_with_models'].includes(grouping))
    throw new EnterpriseError('请选择有效日期和导出分组', 'INVALID_ARGUMENT', 400);
  const contractVersion = 'LITELLM_NATIVE_USAGE_V2';
  const blob = await enterpriseRequest<Blob>({
    url: '/enterprise/ai/usage/exports', method: 'post', responseType: 'blob',
    headers: { 'X-Daswork-AI-Contract': contractVersion },
    data: { contractVersion, startDate: range.startDate, endDate: range.endDate, grouping }
  });
  if (!(blob instanceof Blob) || !/^text\/csv(?:;|$)/i.test(blob.type) || !blob.size || blob.size > 4 * 1024 * 1024)
    throw new EnterpriseError('原生 CSV 响应无法核对，未下载文件', 'NATIVE_USAGE_EXPORT_INVALID', 502);
  return { blob, filename: `organization-usage-${range.startDate}-${range.endDate}-${grouping}.csv` };
}
