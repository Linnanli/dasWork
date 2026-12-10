import { Alert, Button, Card, Descriptions, Spin } from 'antd';
import { getTaskRequestNativeLog } from '@/api/enterprise/taskTraces';
import type { TaskRequestTrace } from '@/api/enterprise/taskTraceTypes';
import { useAiRead } from '../ai-catalog/useAiRead';

const states = { NOT_QUERIED: '未查询：没有已提交的发送占用', UNKNOWN: '原生来源不可核验', MISSING: '本次未查到原生日志', PRESENT: '已核对原请求日志' };
export default function TaskRequestNativeLog({ original }: { original: TaskRequestTrace }) {
  const read = useAiRead(`request-native-log:${original.taskId}:${original.generation}:${original.requestId}`, () => getTaskRequestNativeLog(original));
  const value = read.error ? undefined : read.data, observed = value?.nativeObservation;
  const present = observed?.state === 'PRESENT';
  return <Card size="small" title="原请求原生日志" extra={<Button onClick={() => void read.refresh()}>刷新原生日志</Button>}>
    <Alert type="info" title="只读查回，不重新调用模型" description="金额为 LiteLLM 原生计算原值，币种未核验；不是供应商结算凭证。未查到日志不证明未执行或费用为零，原生成功不代表业务完成。" />
    {read.loading && <Spin />}{read.error && <Alert type="error" title={read.error} />}
    {value && observed && <Descriptions column={{ xs: 1, md: 2 }} items={[
      { key: 'state', label: '本次查回状态', children: states[observed.state] },
      { key: 'versions', label: '读取时请求 / 凭据版本', children: `${value.requestVersion} / ${value.credentialVersion}` },
      { key: 'time', label: '查回时间', children: observed.observedAt ?? value.asOf },
      ...(present ? [
        { key: 'request', label: '原生请求编号', children: observed.nativeRequestId },
        { key: 'call', label: '原生调用编号', children: observed.nativeCallId },
        { key: 'amount', label: '原生计算费用（币种未核验）', children: observed.rawAmount },
        { key: 'status', label: '原生日志状态', children: observed.nativeStatus === 'success' ? '原生调用成功' : observed.nativeStatus === 'failure' ? '原生调用失败' : '未识别' },
        { key: 'start', label: '原生开始时间', children: observed.startedAt },
        { key: 'end', label: '原生结束时间', children: observed.endedAt },
        { key: 'duration', label: '原生日志耗时', children: observed.duration.state === 'OBSERVED' ? `${observed.duration.milliseconds} 毫秒` : '未知：原生耗时缺失或无效' },
        { key: 'firstToken', label: '首 token 时间', children: '未知：日志来源尚不能核验流式模式及首 token 时间' },
        { key: 'source', label: '本次来源', children: observed.source }
      ] : [])
    ]} />}
    {present && <Alert type="info" title="耗时仅供参考" description="使用原生日志返回的总耗时；原生接口可能以开始、结束时间补算。它不代表纯模型耗时、业务完成耗时或首 token 时间。" />}
  </Card>;
}
