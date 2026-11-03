import { Alert, Button, Card, Descriptions, Typography } from 'antd';
import type { SubjectType } from '@/api/enterprise/aiTypes';
import type { NativePermissionVersions } from '@/api/enterprise/nativePermissionTypes';
import { getNativePermissionSync } from '@/api/enterprise/ai';
import NativePermissionAuthenticationFailures from './NativePermissionAuthenticationFailures';
import { useAiRead } from './useAiRead';

const sourceStates: Record<string, string> = {
  MISSING: '尚未生成权限计算结果',
  STALE: '权限计算结果版本已过期',
  SCOPE_MISSING: '当前主体尚无权限计算结果',
  CURRENT: '权限计算来源版本一致'
};
const reasons: Record<string, string> = {
  PERMISSION_PROJECTION_MISSING: '等待权限计算',
  PERMISSION_PROJECTION_STALE: '等待按最新配置重新计算',
  PERMISSION_PROJECTION_SCOPE_MISSING: '等待当前主体的计算结果',
  PERMISSION_TEAM_NOT_PLANNED: '部分部门尚未建立同步计划',
  PERMISSION_TEAM_WRITE_PENDING: '部分部门等待原生写入',
  PERMISSION_TEAM_WRITE_UNKNOWN: '存在尚未确认回执的原生写入',
  PERMISSION_TEAM_READ_MISMATCH: '部分部门读回结果与期望不一致',
  PERMISSION_TEAM_READ_UNKNOWN: '部分部门读回状态未知',
  PERMISSION_KEY_CLEANUP_PENDING: '旧 Key 清理尚未完成',
  PERMISSION_KEY_CLEANUP_UNVERIFIED: '部分旧 Key 清理状态尚未确认',
  PERMISSION_FLEET_UNVERIFIED: '完整网关范围生效尚未确认'
};
const versions = (value: NativePermissionVersions | null) =>
  value ? `配置 ${value.controlVersion} / 权限 ${value.policyEpoch} / 组织 ${value.organizationVersion}` : '尚无结果';

/** The selected subject's calculation and enterprise-wide cleanup progress have different scopes. */
export default function NativePermissionSyncStatus({
  subjectType,
  subjectId,
  grantVersion
}: {
  subjectType: SubjectType;
  subjectId: string;
  grantVersion: string;
}) {
  const current = useAiRead(`native-permission:${subjectType}:${subjectId}:${grantVersion}`, async () => {
    const value = await getNativePermissionSync(subjectType, subjectId);
    if (
      value.contractVersion !== 'LITELLM_NATIVE_V1' ||
      value.schemaVersion !== 'NATIVE_PERMISSION_SYNC_V1' ||
      value.subjectType !== subjectType ||
      value.subjectId !== subjectId
    )
      throw new Error('权限同步查询合同不匹配，请刷新后重试');
    return value;
  });
  const value = current.data;
  return (
    <Card
      size="small"
      title="旧 Team / 任务 Key 同步记录（原范围）"
      style={{ marginTop: 16 }}
      extra={<Button onClick={() => void current.refresh()}>刷新同步状态</Button>}
      loading={current.loading}
    >
      <Typography.Paragraph type="secondary">以下记录保留旧链路的原范围，不表示会话 Key 授权已同步或新链路已验收。</Typography.Paragraph>
      {current.error && (
        <Alert
          type="error"
          title={current.error}
          description={value ? '下方保留上次查询结果，当前同步状态尚未确认。' : '当前同步状态尚未确认，请稍后刷新。'}
          style={{ marginBottom: 16 }}
        />
      )}
      {value && (
        <>
          <Alert
            type="warning"
            title="网关生效尚未确认"
            description="授权保存、原生写入回执和读回匹配分别展示；完整网关范围及认证缓存的生效核对仍待完成。"
          />
          <Descriptions
            title="当前主体权限计算"
            size="small"
            column={{ xs: 1, sm: 2 }}
            style={{ marginTop: 16 }}
            items={[
              {
                key: 'state',
                label: '计算状态',
                children: sourceStates[value.projection.sourceState] ?? '计算状态未知'
              },
              { key: 'models', label: '上次计算模型数', children: value.projection.subjectModelCount ?? '尚无结果' },
              { key: 'source', label: '业务期望版本', children: versions(value.source) },
              { key: 'computed', label: '计算采用版本', children: versions(value.projection.versions) },
              { key: 'calculated', label: '计算时间', children: value.projection.calculatedAt ?? '尚未计算' },
              { key: 'confirmed', label: '网关确认生效版本', children: '尚未确认' },
              { key: 'qualification', label: '当前模型资格', children: '本查询尚未核验' },
              { key: 'asOf', label: '状态查询时间', children: value.asOf }
            ]}
          />
          <Descriptions
            title="全企业部门同步进度"
            size="small"
            column={{ xs: 1, sm: 3 }}
            items={[
              { key: 'total', label: '本批次部门数', children: value.enterpriseTeams.total },
              { key: 'unplanned', label: '尚未计划', children: value.enterpriseTeams.unplanned },
              { key: 'notStarted', label: '等待写入', children: value.enterpriseTeams.notStarted },
              { key: 'waiting', label: '等待原写入回执', children: value.enterpriseTeams.waitingForOriginalAck },
              { key: 'unknown', label: '本批次写入回执未确认', children: value.enterpriseTeams.writeUnknown },
              {
                key: 'previous',
                label: '历史写入回执未确认',
                children: value.enterpriseTeams.previousUnresolvedWrites
              },
              { key: 'ack', label: '已收到写入回执', children: value.enterpriseTeams.acknowledged },
              { key: 'observed', label: '仅核对已有配置', children: value.enterpriseTeams.observedOnly },
              { key: 'matched', label: '读回匹配', children: value.enterpriseTeams.readMatched },
              { key: 'mismatch', label: '读回不一致', children: value.enterpriseTeams.readMismatch },
              { key: 'readUnknown', label: '读回未知', children: value.enterpriseTeams.readUnknown },
              { key: 'unobserved', label: '尚未读回', children: value.enterpriseTeams.readUnobserved },
              { key: 'checked', label: '最近原生读回时间', children: value.enterpriseTeams.lastCheckedAt ?? '尚未读回' }
            ]}
          />
          <Typography.Paragraph type="secondary">
            写入回执与读回是两个观察维度，数量可以重叠；上述为全企业进度。
          </Typography.Paragraph>
          <Descriptions
            title="全企业旧 Key 清理进度（含历史批次）"
            size="small"
            column={{ xs: 1, sm: 3 }}
            items={[
              { key: 'total', label: '累计清理目标', children: value.enterpriseKeys.total },
              { key: 'pending', label: '等待清理确认', children: value.enterpriseKeys.pending },
              { key: 'unsent', label: '发送前已终止', children: value.enterpriseKeys.terminatedBeforeSend },
              { key: 'deleted', label: '原生删除已确认', children: value.enterpriseKeys.deletionConfirmed },
              { key: 'other', label: '其他待核对状态', children: value.enterpriseKeys.other }
            ]}
          />
          <Typography.Paragraph>
            待完成事项：{value.blockedReasons.map(code => reasons[code] ?? '存在待核对事项').join('；')}
          </Typography.Paragraph>
          <NativePermissionAuthenticationFailures />
        </>
      )}
    </Card>
  );
}
