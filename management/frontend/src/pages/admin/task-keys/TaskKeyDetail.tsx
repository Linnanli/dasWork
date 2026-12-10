import { Alert, Button, Card, Descriptions, Spin } from 'antd';
import { getTaskKey } from '@/api/enterprise/taskKeys';
import { useAiRead } from '../ai-catalog/useAiRead';

const labels: Record<string, string> = {
  NOT_QUERIED: '尚未发送，未查询', PRESENT: '查回存在', MISSING: '查回缺失', UNKNOWN: '查回未知',
  MATCHED: '原身份匹配', NOT_VISIBLE: '无法比较', UNCONFIRMED: '原身份未登记', CONFLICT: '原身份冲突',
  PENDING: '等待清理', CONFIRMED: '已确认清理', NOT_REQUIRED: '无需清理'
};
export const keyLabel = (value: string) => labels[value] ?? value;
const subjectLabels = { MATCHED: '与签发主体快照一致', MISMATCH: '签发主体快照已变化', UNKNOWN: '当前受信映射不可核验' };
const policyLabels = { ALLOWED: '当前模型授权允许', DENIED: '当前模型授权拒绝', UNKNOWN: '当前模型授权未知' };
const mappingLabels = { MATCHED: '活动版本与签发版本一致', CHANGED: '活动版本与签发版本不同', UNAVAILABLE: '当前活动映射不可用' };

export default function TaskKeyDetail({ taskId, credentialId, generation }: {
  taskId: string; credentialId: string; generation?: string;
}) {
  const read = useAiRead(`task-key:${taskId}:${generation ?? ''}:${credentialId}`, () => getTaskKey(taskId, credentialId, generation));
  const view = read.error ? undefined : read.data;
  const c = view?.credential, native = view?.nativeObservation;
  const subjects = view?.currentSubjects.subjects, policy = view?.currentModelAuthorization, mapping = view?.currentModelMapping;
  const expiry = native?.visibility === 'PRESENT' && native.identityState === 'MATCHED' ? native.expiresAt : null;
  return <Card title="执行凭据诊断" size="small" extra={<Button onClick={() => void read.refresh()}>重新查回所选凭据</Button>}>
    {read.loading && <Spin />}
    {read.error && <Alert type="error" title={read.error} />}
    {view && c && native && <>
      <Alert type="info" showIcon title="签发快照与当前观察分别显示"
        description="当前受信映射来自业务记录，模型授权复用当前授权策略；授权允许不代表此历史凭据可执行，实际调用仍需租约、预算和运行时准入。业务撤权与原生清理分别核对，查回缺失不证明从未调用。" />
      <Descriptions column={{ xs: 1, md: 2 }} size="small" items={[
        { key: 'id', label: '业务凭据编号', children: c.businessCredentialId },
        { key: 'purpose', label: '用途', children: '员工业务执行' },
        { key: 'task', label: '业务任务', children: c.taskId },
        { key: 'generation', label: '签发代次', children: c.generation },
        { key: 'user', label: '签发业务员工', children: view.businessUserId },
        { key: 'organization', label: '签发原生企业', children: view.issuedSubjects.organizationId },
        { key: 'nativeUser', label: '签发原生用户', children: view.issuedSubjects.userId },
        { key: 'team', label: '签发直属 Team', children: view.issuedSubjects.teamId },
        { key: 'tags', label: '签发祖先 Tags', children: view.issuedSubjects.ancestorTags.join(' → ') },
        { key: 'versions', label: '签发组织 / 策略版本', children: `${view.issuedSubjects.organizationVersion} / ${view.issuedSubjects.policyEpoch}` },
        { key: 'binding', label: '绑定 / 租约', children: `${c.bindingId} / ${c.leaseId}` },
        { key: 'model', label: '签发模型 / 版本 / 价格版本', children: `${view.issuedModel.modelId} / ${view.issuedModel.modelRevision} / ${view.issuedModel.priceRevision}` },
        { key: 'route', label: '签发路由', children: view.issuedModel.route },
        { key: 'endpoints', label: '允许端点', children: view.issuedModel.allowedEndpoints.join('、') },
        { key: 'subjects', label: '当前主体快照核对', children: subjectLabels[view.currentSubjects.state] },
        { key: 'currentSubjects', label: '当前企业 / 用户 / 直属 Team', children: subjects ? `企业 ${subjects.organizationId}；用户 ${subjects.userId}；直属 Team ${subjects.teamId}` : '未知' },
        { key: 'currentTags', label: '当前祖先 Tags', children: subjects ? `当前路径：${subjects.ancestorTags.join(' → ')}` : '未知' },
        { key: 'currentVersions', label: '当前组织 / 策略版本', children: subjects ? `${subjects.organizationVersion} / ${subjects.policyEpoch}` : '未知' },
        { key: 'subjectSource', label: '当前主体来源 / 观察时间', children: `${view.currentSubjects.source === 'TRUSTED_BUSINESS_PG' ? '受信业务记录' : '来源不可核验'} / ${view.currentSubjects.observedAt}` },
        { key: 'subjectReasons', label: '主体变化或未知原因', children: view.currentSubjects.reasonCodes.join('、') || '无' },
        { key: 'modelAuth', label: '当前业务模型授权', children: policy && policyLabels[policy.state] },
        { key: 'modelAuthReasons', label: '模型授权拒绝或未知原因', children: policy?.reasons.map(item => `${item.code}（${item.sourceType}:${item.sourceId}）`).join('、') || '无' },
        { key: 'policyVersions', label: '授权组织 / 策略 / 控制版本', children: `${policy?.organizationVersion ?? '未知'} / ${policy?.policyEpoch ?? '未知'} / ${policy?.controlVersion ?? '未知'}` },
        { key: 'policySource', label: '模型授权来源 / 观察时间', children: `${policy?.source === 'CURRENT_D01_POLICY' ? '当前模型授权策略' : '来源不可核验'} / ${policy?.observedAt}` },
        { key: 'modelMapping', label: '当前模型映射核对', children: mapping && mappingLabels[mapping.state] },
        { key: 'currentMapping', label: '当前活动模型 / 价格版本 / 路由', children: mapping?.state !== 'UNAVAILABLE' ? `${mapping?.modelRevision} / ${mapping?.priceRevision} / ${mapping?.route}` : '无可用活动映射' },
        { key: 'auth', label: '当前执行授权', children: '尚未核验（仍需实际调用准入）' },
        { key: 'created', label: '业务记录创建时间', children: c.createdAt },
        { key: 'send', label: '签发发送占用时间', children: c.sendStartedAt ?? '尚无记录' },
        { key: 'state', label: '业务状态 / 版本', children: `${c.state} / ${c.version}` },
        { key: 'revoked', label: '业务撤权时间', children: c.businessRevokedAt ?? '尚无撤权记录' },
        { key: 'native', label: '本次原生查回', children: keyLabel(native.visibility) },
        { key: 'identity', label: '本次原身份核对', children: keyLabel(native.identityState) },
        { key: 'expiry', label: '本次查回到期时间', children: expiry ?? '未知' },
        { key: 'observed', label: '原生观察时间', children: native.observedAt ?? '尚未查回' },
        { key: 'cleanup', label: '原生清理状态', children: keyLabel(c.nativeCleanupState) },
        { key: 'asOf', label: '业务事实读取时间', children: view.asOf }
      ]} />
    </>}
  </Card>;
}
