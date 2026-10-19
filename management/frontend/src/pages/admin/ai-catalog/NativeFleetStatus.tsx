import { Alert, Button, Card, Descriptions, Space, Typography } from 'antd';
import { getAiNativeFleetCurrent } from '@/api/enterprise/ai';
import { joinedReasons } from './labels';
import { useAiRead } from './useAiRead';

const states: Record<string, string> = {
  NOT_CONFIGURED: '尚未配置正式采集来源',
  ENTERPRISE_MISMATCH: '采集清单与当前企业不匹配',
  NOT_YET_VALID: '采集来源尚未生效',
  EXPIRED: '采集来源已过期',
  INCOMPLETE: '声明的容器元数据未覆盖全部主机',
  CURRENT_DECLARED_METADATA: '声明的容器元数据已覆盖全部主机'
};

/** Read-only global fleet status; no model check, activation or retirement action is inferred from it. */
export default function NativeFleetStatus() {
  const current = useAiRead('native-fleet-current', getAiNativeFleetCurrent, () => 15_000);
  const value = current.data;
  return (
    <Card
      size="small"
      title="LiteLLM 实例盘点"
      extra={<Button onClick={() => void current.refresh()}>重新读取</Button>}
      loading={current.loading}
    >
      {current.error && (
        <Alert
          type="error"
          title={current.error}
          description="当前盘点状态无法核对，请重新读取。"
          style={{ marginBottom: 16 }}
        />
      )}
      {!current.error && value && (
        <>
          <Alert
            type={value.state === 'CURRENT_DECLARED_METADATA' ? 'info' : 'warning'}
            title={states[value.state] ?? value.state}
            description="签名只证明提交的快照来自已配置的采集公钥；盘点结果不证明实际机器、全部工作进程或费用已结清，也不授予模型激活或退役资格。"
          />
          <Descriptions
            size="small"
            column={{ xs: 1, sm: 2 }}
            style={{ marginTop: 16 }}
            items={[
              { key: 'revision', label: '清单版本', children: value.manifestRevision ?? '未配置' },
              { key: 'observations', label: '已接纳采集器观察', children: value.observations.length },
              { key: 'missing', label: '缺少当前观察的主机', children: value.missingHostIds.join('、') || '无' },
              { key: 'retirement', label: '退役结论', children: '未核验' }
            ]}
          />
          <Typography.Paragraph>阻断原因：{joinedReasons(value.blockedReasons)}</Typography.Paragraph>
          {value.observations.length > 0 && (
            <Typography.Paragraph>
              下方是各采集器最近一次原回执；超过有效截止的回执不计入当前主机覆盖。
            </Typography.Paragraph>
          )}
          {value.observations.map(observation => (
            <Card size="small" key={observation.captureId} title={`采集器 ${observation.collectorId}`} style={{ marginTop: 12 }}>
              <Space direction="vertical">
                <Typography.Text>范围：{observation.hostIds.join('、')}</Typography.Text>
                <Typography.Text>原快照完成：{observation.finishedAt}</Typography.Text>
                <Typography.Text>有效截止：{observation.usableUntil}</Typography.Text>
                <Typography.Text>来源签名：已按部署公钥核验；退役条件：未核验</Typography.Text>
              </Space>
            </Card>
          ))}
        </>
      )}
    </Card>
  );
}
