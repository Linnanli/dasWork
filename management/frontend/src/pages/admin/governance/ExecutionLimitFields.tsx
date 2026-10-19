import { Alert, Button, Col, Form, InputNumber, Row, Typography, type FormInstance } from 'antd';
import { useEffect, useState } from 'react';
import { getGovernanceExecutionLimits } from '@/api/enterprise/governance';
import type { EditorValues } from './PolicyFields';
import { useAiRead } from '../ai-catalog/useAiRead';
import { availableExecutionLimits, executionLimitKeys } from './executionLimits';
import { actionLabels, limitLabels } from './language';

export default function ExecutionLimitFields({ form }: { form: FormInstance<EditorValues> }) {
  const source = useAiRead('governance-execution-limits', getGovernanceExecutionLimits, () => 15_000);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const view = source.error ? undefined : availableExecutionLimits(source.data, now);
  const actions: string[] = Form.useWatch(['scope', 'actions'], form) ?? [];
  const applicable = !!view && actions.length > 0 && actions.every(action => view.actions.includes(action));
  return (
    <>
      <Alert
        type={view ? 'info' : 'warning'}
        title={view ? `D06 实测范围 · 版本 ${view.revision}` : 'D06 实测范围不可用'}
        description={
          view ? (
            <>
              <div>摘要：{view.digest}</div>
              <div>有效至：{view.validUntil}</div>
              <div>测量证据引用：{view.measurement!.evidenceRef}</div>
              <div>证据摘要：{view.measurement!.evidenceSha256}</div>
              <div>测量时间：{view.measurement!.measuredAt}</div>
              <div>
                环境 / 负载：{view.measurement!.environmentRef} / {view.measurement!.workloadRef}
              </div>
              <div>覆盖动作：{view.actions.map(action => actionLabels[action] ?? action).join('、')}</div>
            </>
          ) : (
            (source.error ??
            (source.loading
              ? '正在读取实测范围'
              : source.data?.blockedReasons.join('、') || '范围已过期或不完整，请重新读取；已有草稿值保留核对。'))
          )
        }
      />
      <Button onClick={() => void source.refresh()}>刷新 D06 实测范围</Button>
      {view && !applicable && (
        <Alert
          type="warning"
          title="当前适用动作尚未全部纳入 D06 测量"
          description="可继续编辑草稿；服务端会阻止使用缺少测量覆盖的范围发布。"
        />
      )}
      <Row gutter={16}>
        {executionLimitKeys.map(key => {
          const range = applicable ? view?.ranges[key] : undefined;
          return (
            <Col xs={24} md={12} key={key}>
              <Form.Item
                name={['content', 'limits', key]}
                label={limitLabels[key]}
                extra={
                  range ? `实测合法范围：${range.min}～${range.max}` : '未取得适用的实测范围；输入值仅保存为待验证草稿'
                }
                rules={[
                  {
                    required: true,
                    type: 'integer',
                    min: range?.min ?? 1,
                    max: range?.max ?? Number.MAX_SAFE_INTEGER,
                    message: range ? `请输入 ${range.min}～${range.max} 的整数` : '请输入有限正整数'
                  }
                ]}
              >
                <InputNumber
                  precision={0}
                  min={range?.min ?? 1}
                  max={range?.max ?? Number.MAX_SAFE_INTEGER}
                  style={{ width: '100%' }}
                />
              </Form.Item>
            </Col>
          );
        })}
      </Row>
      <Typography.Paragraph>
        并发数不得大于总调用数，探针并发不得大于工具并发。范围与测量引用由服务端部署配置提供；它们不证明运行时已执行累计限额或熔断。
      </Typography.Paragraph>
    </>
  );
}
