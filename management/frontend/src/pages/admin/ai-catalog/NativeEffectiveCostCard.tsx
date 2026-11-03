import { Alert, Button, Card, Table, Typography } from 'antd';
import { useState } from 'react';
import type { NativeEffectiveCostView } from '@/api/enterprise/aiTypes';
import { getAiNativeEffectiveCost } from '@/api/enterprise/ai';
import { commonPriceFields } from './NativeModelPriceFields';
import { useAiRead } from './useAiRead';

const states: Record<NativeEffectiveCostView['state'], string> = {
  NOT_SAVED: '尚未保存原生配置',
  CONFIGURATION_UNCONFIRMED: '配置保存结果尚未确认，请先查询原保存',
  AVAILABLE: '已读取当前配置的原生价格',
  UNAVAILABLE: '当前原生价格无法核对',
  SUPERSEDED: '配置或供应商关联已变化，请重新保存并核对'
};

/** Reads only; a local price sample is independent of configuration save, health and activation. */
export default function NativeEffectiveCostCard({ modelId, modelVersion }: { modelId: string; modelVersion: string }) {
  const result = useAiRead(`native-effective-cost:${modelId}:${modelVersion}`, () => getAiNativeEffectiveCost(modelId));
  const [refreshing, setRefreshing] = useState(false);
  const value = !result.error && !refreshing ? result.data : undefined;
  const fields =
    value?.state === 'AVAILABLE'
      ? [...new Set([...commonPriceFields.map(([name]) => name), ...Object.keys(value.pricing)])]
      : [];
  return (
    <Card size="small" title="当前有效费用采样" data-testid="native-effective-cost">
      <Alert
        type="warning"
        title="币种未核验"
        description="以下为原生单位和采样时的值。人工覆盖声明人民币；原生回退的币种仍需核对，不能直接作为人民币结算价。未提供的费项不能按零价处理。"
      />
      <Typography.Paragraph type="secondary">
        采样只反映本次管理通道读取结果，不能确认全部执行实例、实际计费、基础检查或启用状态；高级价格块中未列出的适用费项仍需核对。
      </Typography.Paragraph>
      {result.error && <Alert type="error" title={result.error} description="本次读取失败，旧采样已隐藏。" />}
      {value && (
        <>
          <Typography.Paragraph>
            {states[value.state]} · 采样时间：{value.observedAt ?? '尚无采样'}
          </Typography.Paragraph>
          {value.errorCode && <Typography.Paragraph>原因：{value.errorCode}</Typography.Paragraph>}
          {value.state === 'AVAILABLE' && (
            <Table
              size="small"
              pagination={false}
              rowKey="name"
              dataSource={fields.map(name => ({ name, price: value.pricing[name], source: value.sources[name] }))}
              columns={[
                {
                  title: '费项',
                  dataIndex: 'name',
                  render: name => commonPriceFields.find(([key]) => key === name)?.[1] ?? name
                },
                {
                  title: '原生值（币种未核验）',
                  dataIndex: 'price',
                  render: price =>
                    price === undefined ? (
                      '未提供（不能按零价）'
                    ) : typeof price === 'string' ? (
                      price
                    ) : (
                      <pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(price, null, 2)}</pre>
                    )
                },
                {
                  title: '单位',
                  dataIndex: 'name',
                  render: name =>
                    name.endsWith('_per_token') || name.endsWith('_token_cost')
                      ? '每 token'
                      : name.endsWith('_per_second')
                        ? '每秒'
                        : '原生字段单位'
                },
                {
                  title: '来源',
                  dataIndex: 'source',
                  render: source =>
                    source === 'EXPLICIT_OVERRIDE' ? '人工覆盖' : source === 'NATIVE_FALLBACK' ? '原生回退' : '未知'
                }
              ]}
            />
          )}
        </>
      )}
      <Button
        aria-label="重新读取当前费用"
        aria-busy={result.loading || refreshing}
        loading={result.loading || refreshing}
        disabled={refreshing}
        onClick={async () => {
          setRefreshing(true);
          try {
            await result.refresh();
          } finally {
            setRefreshing(false);
          }
        }}
      >
        重新读取当前费用
      </Button>
    </Card>
  );
}
