import { Alert, Descriptions, List, Typography } from 'antd';
import type { ImpactPreview } from '@/api/enterprise/aiTypes';
import { joinedReasons } from './labels';

export default function ImpactSummary({ preview }: { preview: ImpactPreview }) {
  const count = (value: number | null) => (value === null ? '尚不可核对' : value);
  return (
    <>
      <Typography.Paragraph>
        影响截点 {preview.counts.asOf} · 预览有效至 {preview.expiresAt}
      </Typography.Paragraph>
      <Descriptions
        size="small"
        column={2}
        items={[
          { key: 'models', label: '关联模型', children: count(preview.counts.modelCount) },
          { key: 'people', label: '受影响人数', children: count(preview.counts.affectedUserCount) },
          { key: 'lost', label: '失权人数', children: count(preview.counts.lostUserCount) },
          { key: 'gained', label: '新增有效人数', children: count(preview.counts.gainedUserCount) },
          { key: 'default', label: '默认失权人数', children: count(preview.counts.defaultLostUserCount) },
          { key: 'running', label: '进行中任务', children: count(preview.counts.runningTaskCount) },
          { key: 'unknown', label: '待核对依赖', children: count(preview.counts.unknownDependencyCount) }
        ]}
      />
      {preview.warnings.length > 0 && (
        <Alert type="warning" title="需要核对" description={joinedReasons(preview.warnings)} />
      )}
      {preview.blockedReasons.length > 0 && (
        <Alert type="error" title="当前不能确认" description={joinedReasons(preview.blockedReasons)} />
      )}
      {preview.samples.length > 0 && (
        <List
          size="small"
          header="影响样本（完整范围以服务端确认时为准）"
          dataSource={preview.samples}
          renderItem={item => (
            <List.Item>
              {item.label} · {item.id}
              {item.reasonCodes.length > 0 ? ' · ' + joinedReasons(item.reasonCodes) : ''}
            </List.Item>
          )}
        />
      )}
    </>
  );
}
