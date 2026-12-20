import { Alert, Button, Space, Table, Typography } from 'antd';
import { useMemo, useRef, useState } from 'react';
import {
  checkNativeDeployment,
  getNativeHealth,
  type NativeDeployment,
  type NativeHealthRecord
} from '@/api/enterprise/nativeCatalog';
import { errorText } from '@/api/enterprise/request';
import { denied } from './access';
import AiEditorModal from './AiEditorModal';
import { useNativeWrite } from './NativeCatalogEditors';
import { useAiRead } from './useAiRead';

export const healthLabels = {
  healthy: '通过',
  unhealthy: '异常',
  unknown: '结果未知',
  stale: '配置已变化',
  none: '未检查'
};
const failures: Record<string, string> = {
  NATIVE_HEALTH_UPSTREAM_AUTH: '上游认证失败',
  NATIVE_HEALTH_UPSTREAM_RATE_LIMIT: '上游限流',
  NATIVE_HEALTH_UPSTREAM_MODEL_NOT_FOUND: '上游模型不存在',
  NATIVE_HEALTH_UPSTREAM_BAD_REQUEST: '上游拒绝请求参数',
  NATIVE_HEALTH_UPSTREAM_CONNECTION: '上游连接失败或超时',
  NATIVE_MODEL_ENDPOINT_UNHEALTHY: '端点异常'
};
type Result = {
  status: keyof typeof healthLabels;
  checkedAt?: string;
  lastSuccess?: string;
  summary?: string;
};

export function showTime(value?: string | null) {
  return value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : '—';
}

function mergeHealth(previous: Result | undefined, next: Result): Result {
  const success = (result?: Result) => (result?.status === 'healthy' ? result.checkedAt : result?.lastSuccess);
  const lastSuccess = [success(previous), success(next)]
    .filter((v): v is string => !!v)
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const latest =
    previous?.checkedAt && next.checkedAt && Date.parse(previous.checkedAt) > Date.parse(next.checkedAt)
      ? previous
      : next;
  return { ...latest, lastSuccess };
}

export function useCatalogHealth(active: boolean, rows: NativeDeployment[]) {
  const read = useAiRead('catalog-health:' + active, () => (active ? getNativeHealth() : Promise.resolve([])));
  const [local, setLocal] = useState(new Map<string, Result>());
  const [invalidated, setInvalidated] = useState(new Map<string, number>());
  const byId = useMemo(() => {
    const stored = new Map(read.data?.map((item: NativeHealthRecord) => [item.id, item]));
    const result = new Map<string, Result>();
    for (const row of rows) {
      const latest = stored.get(row.id);
      const manual = local.get(row.id);
      const value = latest ? mergeHealth(manual, latest) : manual;
      if (!value) continue;
      const changedAt = Math.max(Date.parse(row.updatedAt ?? '') || 0, invalidated.get(row.id) ?? 0);
      result.set(
        row.id,
        value.checkedAt && changedAt > Date.parse(value.checkedAt)
          ? { ...value, status: 'stale', summary: '请重新检查当前配置' }
          : value
      );
    }
    return result;
  }, [read.data, rows, local, invalidated]);
  return {
    byId,
    error: read.error,
    refresh: read.refresh,
    invalidate(ids: string[]) {
      const now = Date.now();
      setInvalidated(previous => {
        const next = new Map(previous);
        for (const id of ids) next.set(id, now);
        return next;
      });
    },
    record(id: string, value: Result) {
      setLocal(previous => new Map(previous).set(id, mergeHealth(byId.get(id), value)));
    }
  };
}
export type CatalogHealth = ReturnType<typeof useCatalogHealth>;

export default function NativeHealth({
  rows,
  health,
  onClose,
  batch
}: {
  rows: NativeDeployment[];
  health: CatalogHealth;
  onClose: () => void;
  batch: boolean;
}) {
  const write = useNativeWrite();
  const [checking, setChecking] = useState<string>();
  const [completed, setCompleted] = useState<number>();
  const stop = useRef(false);
  const submit = () =>
    write.send(
      async current => {
        stop.current = false;
        let done = 0;
        setCompleted(done);
        for (const row of rows) {
          if (stop.current || !current()) break;
          setChecking(row.id);
          let result: Result;
          try {
            const { healthy, unhealthy, errorCode } = await checkNativeDeployment(row.id);
            result = {
              status: unhealthy > 0 ? 'unhealthy' : healthy > 0 ? 'healthy' : 'unknown',
              summary: [`健康 ${healthy} · 异常 ${unhealthy}`, errorCode && failures[errorCode]]
                .filter(Boolean)
                .join(' · ')
            };
          } catch (error) {
            if (denied(error)) throw error;
            result = { status: 'unknown', summary: errorText(error) };
          }
          if (!current()) break;
          health.record(row.id, { ...result, checkedAt: new Date().toISOString() });
          setCompleted(++done);
        }
      },
      () => setChecking(undefined)
    );
  return (
    <AiEditorModal
      title={batch ? '批量检查端点' : '部署健康检查'}
      width={950}
      onClose={onClose}
      closeLabel="关闭"
      confirmLoading={write.busy}
      footer={
        <Space>
          {write.busy && batch && (
            <Button
              onClick={() => {
                stop.current = true;
              }}
            >
              停止后续检查
            </Button>
          )}
          <Button type="primary" loading={write.busy} onClick={() => void submit()}>
            执行检查
          </Button>
        </Space>
      }
    >
      <Typography.Paragraph>
        将按部署 ID 依次检查 {rows.length} 个端点，可能产生上游费用。检查不会改变路由状态。
      </Typography.Paragraph>
      {completed !== undefined && (
        <p role="status">
          本次已检查 {completed} / {rows.length}
        </p>
      )}
      {write.failure && <Alert type="error" title={write.failure.message} />}
      <Table
        size="small"
        rowKey="id"
        dataSource={rows}
        pagination={rows.length > 10 ? { pageSize: 10 } : false}
        scroll={{ x: 720 }}
        columns={[
          {
            title: '模型组 / 部署 ID',
            render: (_, row) => (
              <>
                {row.group}
                <br />
                <Typography.Text copyable>{row.id}</Typography.Text>
              </>
            )
          },
          {
            title: '最近结果',
            render: (_, row) =>
              checking === row.id ? '检查中' : healthLabels[health.byId.get(row.id)?.status ?? 'none']
          },
          { title: '检查时间', render: (_, row) => showTime(health.byId.get(row.id)?.checkedAt) },
          {
            title: '最近成功时间',
            render: (_, row) =>
              health.byId.get(row.id)?.lastSuccess ? showTime(health.byId.get(row.id)?.lastSuccess) : '尚无成功记录'
          },
          { title: '摘要', render: (_, row) => health.byId.get(row.id)?.summary ?? '—' }
        ]}
      />
    </AiEditorModal>
  );
}
