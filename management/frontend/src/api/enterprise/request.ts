import axios, { type AxiosRequestConfig } from 'axios';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { appEnv } from '@/utils/env';

export class EnterpriseError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status?: number,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'EnterpriseError';
  }
}

const client = axios.create({ baseURL: appEnv.baseApi, timeout: 30000 });

/** This client never caches request bodies or shares the template administrator token. */
export async function enterpriseRequest<T>(config: AxiosRequestConfig, anonymous = false): Promise<T> {
  const { token, generation } = useEnterpriseStore.getState();
  const clearRequestSession = () => {
    const current = useEnterpriseStore.getState();
    if (!anonymous && token && current.token === token && current.generation === generation) current.clearSession();
  };
  try {
    const response = await client.request({
      ...config,
      headers: {
        ...config.headers,
        ...(token && !anonymous ? { Authorization: `Bearer ${token}` } : {}),
        'Cache-Control': 'no-store'
      }
    });
    const payload = response.data;
    if (payload?.code !== undefined && payload.code !== 200 && payload.code !== 'SUCCESS') {
      throw new EnterpriseError(payload.msg || payload.message || '操作失败', String(payload.errorCode || payload.code), response.status, payload.data);
    }
    return (payload?.code !== undefined ? payload.data : payload) as T;
  } catch (error) {
    if (error instanceof EnterpriseError) {
      if (error.code === '401' || error.code === 'SESSION_EXPIRED') clearRequestSession();
      throw error;
    }
    if (axios.isAxiosError(error)) {
      const payload = error.response?.data;
      const status = error.response?.status;
      if (status === 401) clearRequestSession();
      // Do not expose Axios config: it contains submitted passwords and authorization headers.
      throw new EnterpriseError(
        payload?.msg || payload?.message || (error.code === 'ETIMEDOUT' || error.code === 'ECONNABORTED' ? '响应超时，操作结果待确认' : '连接失败，请重试'),
        String(payload?.errorCode || payload?.code || (status ? status : 'CONNECTION_FAILED')),
        status,
        payload?.retryAfterSeconds !== undefined ? { retryAfterSeconds: payload.retryAfterSeconds } : payload?.data
      );
    }
    throw new EnterpriseError('操作失败，请重试', 'UNKNOWN');
  }
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : '操作失败，请重试';
}

export function isUnknownResult(error: unknown) {
  return error instanceof EnterpriseError && (!error.status || error.status >= 500);
}
