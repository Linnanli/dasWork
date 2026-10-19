import {
  Alert,
  Button,
  Card,
  Col,
  Form,
  Input,
  InputNumber,
  Row,
  Select,
  Space,
  TreeSelect,
  Typography,
  type FormInstance
} from 'antd';
import { useEffect, useState } from 'react';
import type { Content, DataCatalog, DraftFields, Limits } from '@/api/enterprise/governanceTypes';
import { listDepartments, listPeople } from '@/api/enterprise';
import { getGovernanceDataCatalog } from '@/api/enterprise/governance';
import { useAiRead } from '../ai-catalog/useAiRead';
import ExecutionLimitFields from './ExecutionLimitFields';
import {
  actionLabels,
  decisions,
  factLabels,
  factOptions,
  newRuleId,
  newSampleId,
  options,
  stageActions,
  stageLabels
} from './language';
export interface EditorValues extends Omit<DraftFields, 'content'> {
  content: Omit<Content, 'limits'> & { limits: Partial<Limits> };
  reason: string;
}
const required = [{ required: true, message: '请填写此项' }];
const reference = [
  ...required,
  {
    pattern: /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/,
    message: '请输入 1～128 位字母、数字或 . _ : - 引用'
  }
];
const compact = { width: '100%' };
function RuleFields({
  index,
  form,
  catalog
}: {
  index: number;
  form: FormInstance<EditorValues>;
  catalog?: DataCatalog;
}) {
  const rule = Form.useWatch(['content', 'rules', index], form);
  const stages: string[] = rule?.stages ?? [];
  const actions = Object.keys(actionLabels).filter(
    action => stages.length && stages.every(stage => stageActions[stage]?.includes(action))
  );

  return (
    <>
      <Row gutter={16}>
        <Col xs={24} md={12}>
          <Form.Item name={[index, 'ruleId']} label="规则 ID">
            <Input readOnly />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name={[index, 'decision']} label="决策" rules={required}>
            <Select virtual={false} options={options(Object.keys(decisions), decisions)} />
          </Form.Item>
        </Col>
      </Row>
      <Form.Item name={[index, 'stages']} label="执行阶段" rules={required}>
        <Select mode="multiple" virtual={false} options={options(Object.keys(stageActions), stageLabels)} />
      </Form.Item>
      <Typography.Text type="secondary">
        以下条件同时成立时匹配；留空的条件不限制该事实。最终按拒绝、确认、警告、允许依次取优先级。
      </Typography.Text>
      <Row gutter={16}>
        {Object.entries(factOptions)
          .filter(([key]) => key !== 'stage')
          .map(([key, values]) => (
            <Col xs={24} md={12} key={key}>
              <Form.Item name={[index, 'when', key]} label={factLabels[key]}>
                <Select
                  allowClear
                  virtual={false}
                  options={options(key === 'action' ? actions : values, key === 'action' ? actionLabels : {})}
                  placeholder="不限"
                />
              </Form.Item>
            </Col>
          ))}
      </Row>
      {(['resourceRef', 'destinationRef'] as const).map(key => {
        const current = rule?.when?.[key];
        const choices = catalog
          ? key === 'resourceRef'
            ? catalog.resources.map(row => ({
                value: row.resourceRef,
                label: `${row.label} · ${row.sourceCategory} · ${row.classification} · ${row.resourceRef}`,
                disabled: row.state !== 'ACTIVE'
              }))
            : catalog.destinations.map(row => ({
                value: row.destinationRef,
                label: `${row.label} · ${row.kind} · ${row.destinationRef}`,
                disabled: row.state !== 'ACTIVE'
              }))
          : [];
        if (current && !choices.some(choice => choice.value === current))
          choices.push({ value: current, label: `未在当前目录登记 · ${current}`, disabled: true });
        return (
          <Form.Item key={key} name={[index, 'when', key]} label={`${factLabels[key]}（D04 目录）`}>
            {catalog ? (
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                virtual={false}
                options={choices}
                placeholder="请选择登记项"
              />
            ) : (
              <Input readOnly placeholder="D04 目录不可用；已有引用保留核对" />
            )}
          </Form.Item>
        );
      })}
      {rule?.decision === 'CONFIRM' && (
        <>
          <Alert
            type="info"
            title="确认仅支持工具执行前、当前单次操作"
            description="TTL 必须为 1～300 秒；运行时仍须绑定实际操作、参数摘要和当前授权，编辑 TTL 不构成执行许可。"
          />
          <Form.Item
            name={[index, 'confirmation', 'ttlSeconds']}
            label="单次确认有效秒数"
            rules={[{ required: true, type: 'integer', min: 1, max: 300 }]}
          >
            <InputNumber precision={0} min={1} max={300} style={compact} />
          </Form.Item>
        </>
      )}
      <Form.Item name={[index, 'reason']} label="规则命中原因" rules={[...required, { whitespace: true, max: 240 }]}>
        <Input.TextArea maxLength={240} rows={2} />
      </Form.Item>
    </>
  );
}
function SampleFields({ index, form }: { index: number; form: FormInstance<EditorValues> }) {
  const rules = Form.useWatch(['content', 'rules'], form) ?? [];
  const stage = Form.useWatch(['content', 'samples', index, 'facts', 'stage'], form);
  return (
    <>
      <Form.Item name={[index, 'sampleId']} label="样例 ID">
        <Input readOnly />
      </Form.Item>
      <Row gutter={16}>
        {Object.entries(factOptions).map(([key, values]) => (
          <Col xs={24} md={12} key={key}>
            <Form.Item name={[index, 'facts', key]} label={factLabels[key]} rules={required}>
              <Select
                virtual={false}
                options={options(
                  key === 'action' ? (stageActions[stage] ?? []) : values,
                  key === 'stage' ? stageLabels : key === 'action' ? actionLabels : {}
                )}
              />
            </Form.Item>
          </Col>
        ))}
        {['resourceRef', 'destinationRef'].map(key => (
          <Col xs={24} md={12} key={key}>
            <Form.Item name={[index, 'facts', key]} label={`${factLabels[key]}（合成测试事实）`} rules={reference}>
              <Input maxLength={128} />
            </Form.Item>
          </Col>
        ))}
        <Col xs={24} md={12}>
          <Form.Item name={[index, 'expectedDecision']} label="预期决策" rules={required}>
            <Select virtual={false} options={options(Object.keys(decisions), decisions)} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name={[index, 'expectedRuleIds']} label="预期全部命中规则">
            <Select
              mode="multiple"
              virtual={false}
              options={rules.map((rule: { ruleId: string }) => ({
                value: rule.ruleId,
                label: rule.ruleId
              }))}
            />
          </Form.Item>
        </Col>
      </Row>
    </>
  );
}
export default function PolicyFields({ form }: { form: FormInstance<EditorValues> }) {
  const type = Form.useWatch(['scope', 'subjectType'], form);
  const subjectId = Form.useWatch(['scope', 'subjectId'], form);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const directory = useAiRead('governance-data-catalog', getGovernanceDataCatalog, () => 15_000);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const catalog =
    !directory.error &&
    directory.data?.state === 'AVAILABLE' &&
    directory.data.validUntil &&
    Date.parse(directory.data.validUntil) > now
      ? directory.data
      : undefined;
  const departments = useAiRead('governance-departments', listDepartments);
  const people = useAiRead(`governance-people:${type}:${search}:${page}`, () =>
    type === 'USER' ? listPeople({ search, page, pageSize: 20 }) : Promise.resolve(undefined)
  );
  const userOptions = (people.data?.items ?? [])
    .filter(person => person.state === 'ACTIVE')
    .map(person => ({
      value: person.id,
      label: `${person.name} · ${person.login} · ${person.departmentName}`
    }));
  if (type === 'USER' && subjectId && !userOptions.some(person => person.value === subjectId))
    userOptions.push({ value: subjectId, label: `已保存用户 · ${subjectId}` });
  return (
    <Space orientation="vertical" style={compact} size="large">
      <Card title="1. 基本信息与适用范围" size="small">
        <Form.Item name="name" label="策略名称" rules={[...required, { whitespace: true, max: 100 }]}>
          <Input maxLength={100} />
        </Form.Item>
        <Form.Item name="description" label="策略说明" rules={[{ max: 1000 }]}>
          <Input.TextArea maxLength={1000} rows={2} />
        </Form.Item>
        <Form.Item name={['scope', 'subjectType']} label="适用主体类型" rules={required}>
          <Select
            virtual={false}
            options={[
              { value: 'ENTERPRISE', label: '企业' },
              { value: 'DEPARTMENT', label: '部门及下级部门' },
              { value: 'USER', label: '用户' }
            ]}
          />
        </Form.Item>
        {type === 'ENTERPRISE' && (
          <Form.Item name={['scope', 'subjectId']} label="企业 ID">
            <Input readOnly />
          </Form.Item>
        )}
        {type === 'DEPARTMENT' && (
          <>
            <Form.Item name={['scope', 'subjectId']} label="适用部门" rules={required}>
              <TreeSelect
                treeDataSimpleMode
                showSearch
                treeNodeFilterProp="title"
                treeData={departments.data?.items.map(item => ({
                  id: item.id,
                  pId: item.parentId ?? undefined,
                  value: item.id,
                  title: `${item.name} · ${item.id}`,
                  disabled: item.status !== 'ACTIVE'
                }))}
              />
            </Form.Item>
            {departments.error && <Alert type="error" title={departments.error} />}
          </>
        )}
        {type === 'USER' && (
          <>
            <Form.Item name={['scope', 'subjectId']} label="适用用户" rules={required}>
              <Select
                virtual={false}
                showSearch
                filterOption={false}
                onSearch={value => {
                  setSearch(value.trim().slice(0, 128));
                  setPage(1);
                }}
                options={userOptions}
              />
            </Form.Item>
            <Space wrap>
              <Button disabled={page <= 1} onClick={() => setPage(value => value - 1)}>
                人员上一页
              </Button>
              <span>人员第 {page} 页</span>
              <Button disabled={(people.data?.items.length ?? 0) < 20} onClick={() => setPage(value => value + 1)}>
                人员下一页
              </Button>
            </Space>
            {people.error && <Alert type="error" title={people.error} />}
          </>
        )}
        <Form.Item name={['scope', 'actions']} label="适用动作 / 能力" rules={required}>
          <Select mode="multiple" virtual={false} options={options(Object.keys(actionLabels), actionLabels)} />
        </Form.Item>
      </Card>
      <Card title="2. 规则与执行上限" size="small">
        <Alert
          type="warning"
          title="可信目录与正式参数尚待接入"
          description="当前编辑器支持已实现的受限规则语言。分类与外发、资源与确认、产物准入、任务上限、依赖熔断五类模板仍需接入可信目录及经测量确认的参数。这里输入的上限只保存为草稿，不表示已通过正式资格校验。"
        />
        <Alert
          type={catalog ? 'info' : 'warning'}
          title={catalog ? `D04 部署目录 · 版本 ${catalog.revision}` : 'D04 部署目录不可用'}
          description={
            catalog ? (
              <>
                <div>摘要：{catalog.digest}</div>
                <div>有效至：{catalog.validUntil}</div>
                <div>
                  来源类别 {catalog.sourceCategories.length} 项，资源 {catalog.resources.length} 项，出口{' '}
                  {catalog.destinations.length} 项。登记项仍须经过当前权限及运行入口校验。
                </div>
              </>
            ) : (
              (directory.error ??
              (directory.loading
                ? '正在读取目录'
                : directory.data?.blockedReasons.join('、') || '目录已过期，不能选择新引用；已有输入保留核对。'))
            )
          }
        />
        <Button onClick={() => void directory.refresh()}>刷新 D04 目录</Button>
        <ExecutionLimitFields form={form} />
        <Form.List
          name={['content', 'rules']}
          rules={[
            {
              validator: async (_, values) => {
                if (!values?.length || values.length > 256) throw new Error('需要 1～256 条规则');
              }
            }
          ]}
        >
          {(fields, { add, remove }, { errors }) => (
            <Space orientation="vertical" style={compact}>
              {fields.map(field => (
                <Card
                  key={field.key}
                  size="small"
                  title={`规则 ${field.name + 1}`}
                  extra={
                    <Button danger onClick={() => remove(field.name)}>
                      移除此规则
                    </Button>
                  }
                >
                  <RuleFields index={field.name} form={form} catalog={catalog} />
                </Card>
              ))}
              <Button
                disabled={fields.length >= 256}
                onClick={() =>
                  add({
                    ruleId: newRuleId(),
                    stages: [],
                    when: {},
                    decision: 'DENY',
                    reason: '',
                    confirmation: null
                  })
                }
              >
                添加规则
              </Button>
              <Form.ErrorList errors={errors} />
            </Space>
          )}
        </Form.List>
      </Card>
      <Card title="3. 正反样例" size="small">
        <Typography.Paragraph>
          至少包含允许、拒绝样例；规则使用警告或确认时，还需对应样例。样例引用是合成输入，不能替代实际运行时的可信来源。
        </Typography.Paragraph>
        <Form.List
          name={['content', 'samples']}
          rules={[
            {
              validator: async (_, values) => {
                if (values?.length < 2 || values?.length > 512) throw new Error('需要 2～512 个样例');
              }
            }
          ]}
        >
          {(fields, { add, remove }, { errors }) => (
            <Space orientation="vertical" style={compact}>
              {fields.map(field => (
                <Card
                  key={field.key}
                  size="small"
                  title={`样例 ${field.name + 1}`}
                  extra={
                    <Button danger onClick={() => remove(field.name)}>
                      移除此样例
                    </Button>
                  }
                >
                  <SampleFields index={field.name} form={form} />
                </Card>
              ))}
              <Button
                disabled={fields.length >= 512}
                onClick={() => add({ sampleId: newSampleId(), facts: {}, expectedRuleIds: [] })}
              >
                添加样例
              </Button>
              <Form.ErrorList errors={errors} />
            </Space>
          )}
        </Form.List>
      </Card>
    </Space>
  );
}
