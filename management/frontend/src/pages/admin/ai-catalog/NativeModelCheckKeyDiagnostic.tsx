import { Alert, Button, Card, Descriptions, Spin } from 'antd';
import type { NativeModelCheckFacts } from '@/api/enterprise/aiTypes';
import { getAiNativeModelCheckKeyDiagnostic } from '@/api/enterprise/ai';
import { useAiRead } from './useAiRead';

const visibility = { UNOBSERVED: '尚未查回', PRESENT: '查回存在', MISSING: '查回缺失', UNKNOWN: '查回未知' };
const identity = {
  NOT_VISIBLE: '无法比较',
  UNCONFIRMED: '原身份未登记',
  MATCHED: '原身份匹配',
  CONFLICT: '原身份冲突'
};
const cleanup = {
  NOT_REQUIRED: '无需清理',
  PENDING: '等待清理',
  UNKNOWN: '清理结果待核对',
  CONFLICT: '原身份冲突',
  ABSENT_OBSERVED: '已观察到缺失'
};

/** Local, redacted check-Key facts only. Native refresh and cleanup remain at the original check entry. */
export default function NativeModelCheckKeyDiagnostic({ facts }: { facts: NativeModelCheckFacts }) {
  const observed = useAiRead(`check-key-diagnostic:${facts.operationId}`, () =>
    getAiNativeModelCheckKeyDiagnostic(facts.operationId)
  );
  const view = observed.error ? undefined : observed.data;
  const matches =
    view?.purpose === 'MODEL_DIAGNOSTIC' &&
    view.operationId === facts.operationId &&
    view.checkId === facts.checkId &&
    view.businessCredentialId === facts.checkId &&
    view.issuedModel.modelId === facts.modelId &&
    view.issuedModel.modelRevision === facts.modelRevision &&
    view.issuedModel.priceRevision === facts.priceRevision &&
    view.issuedModel.deploymentId === facts.deploymentId;
  return (
    <Card
      size="small"
      title="执行凭据诊断"
      style={{ marginTop: 16 }}
      extra={<Button onClick={() => void observed.refresh()}>重新读取凭据事实</Button>}
    >
      <Alert
        type="info"
        title="所选检查的签发快照"
        description="主体属于专用诊断账户。当前主体与执行授权尚未核验；模型绑定匹配不代表可以继续调用。最近查回缺失不证明从未签发或调用。"
        style={{ marginBottom: 12 }}
      />
      {observed.loading && <Spin />}
      {observed.error && <Alert type="error" title={observed.error} />}
      {view && !matches && <Alert type="error" title="凭据事实与所选检查身份不一致，已隐藏" />}
      {view && matches && (
        <Descriptions
          size="small"
          column={{ xs: 1, sm: 2 }}
          items={[
            { key: 'id', label: '业务凭据编号', children: view.businessCredentialId },
            { key: 'purpose', label: '用途', children: '模型诊断' },
            { key: 'org', label: '签发企业', children: view.issuedSubjects.organizationId },
            { key: 'user', label: '签发诊断账户', children: view.issuedSubjects.userId },
            { key: 'team', label: '签发直属 Team', children: view.issuedSubjects.teamId },
            { key: 'tags', label: '签发全部祖先 Tags', children: view.issuedSubjects.ancestorTags.join(' → ') },
            {
              key: 'versions',
              label: '签发组织 / 策略版本',
              children: `${view.issuedSubjects.organizationVersion} / ${view.issuedSubjects.policyEpoch}`
            },
            { key: 'currentSubjects', label: '当前主体路径', children: '未核验' },
            { key: 'route', label: '签发允许路由', children: view.issuedModel.route },
            { key: 'endpoints', label: '签发允许端点', children: view.issuedModel.allowedEndpoints.join('、') },
            {
              key: 'binding',
              label: '当前模型绑定',
              children:
                view.currentModelBinding?.state === 'CURRENT'
                  ? '与原检查匹配'
                  : view.currentModelBinding?.state === 'CHANGED'
                    ? '已变化'
                    : '无法核验'
            },
            { key: 'authorization', label: '当前执行授权', children: '未核验' },
            { key: 'planned', label: '检查计划时间', children: view.plannedAt },
            { key: 'claim', label: '签发发送占用时间', children: view.issuanceClaimedAt ?? '未占用' },
            { key: 'created', label: '原生创建时间', children: '未记录' },
            { key: 'expires', label: '原定期限', children: view.expiresAt },
            { key: 'native', label: '最近原生查回', children: visibility[view.nativeObservation.visibility] },
            { key: 'identity', label: '最近原身份比较', children: identity[view.nativeObservation.identityState] },
            {
              key: 'nativeExpires',
              label: '该次匹配 Key 到期时间',
              children: view.nativeObservation.expiresAt ?? '无可核验读数'
            },
            { key: 'observed', label: '原生查回时间', children: view.nativeObservation.observedAt ?? '尚未查回' },
            { key: 'revoked', label: '业务撤销时间', children: '未单独记录' },
            { key: 'cleanup', label: '原清理状态', children: cleanup[view.cleanup.state] },
            { key: 'cleanupClaim', label: '清理发送占用时间', children: view.cleanup.sendClaimedAt ?? '未占用' },
            { key: 'asOf', label: '本地读取时间', children: view.asOf }
          ]}
        />
      )}
    </Card>
  );
}
