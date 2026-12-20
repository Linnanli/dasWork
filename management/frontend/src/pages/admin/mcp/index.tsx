import {
  Alert,
  App,
  AutoComplete,
  Avatar,
  Button,
  Card,
  Drawer,
  Form,
  Input,
  Popconfirm,
  Result,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography
} from 'antd';
import { useEffect, useState } from 'react';
import { listDepartments, listPeople } from '@/api/enterprise';
import { connectors, type Draft, type Row, type Scope } from '@/api/enterprise/managedMcp';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { denied } from '../ai-catalog/access';

const transports = { http: 'Streamable HTTP', sse: 'SSE', openapi: 'OpenAPI' };
const authTypes = { none: '无认证', bearer_token: '静态 Bearer', oauth2: 'OAuth 2.0' };
const options = (items: Record<string, string>) => Object.entries(items).map(([value, label]) => ({ value, label }));
const required = [{ required: true, message: '请填写此项' }];
const endpoint = { pattern: /^https:\/\/[^@?#\s]+$/, message: '请输入不含凭据、查询或片段的 HTTPS 地址' };
type Option = { value: string; label: string };

function Manager() {
  const { message } = App.useApp();
  const [rows, setRows] = useState<Row[]>([]);
  const [editing, setEditing] = useState<Row | 'new'>();
  const [publishing, setPublishing] = useState<Row>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lost, setLost] = useState(false);
  const [tools, setTools] = useState<string[]>([]);
  const [departments, setDepartments] = useState<Option[]>([]);
  const [employees, setEmployees] = useState<Option[]>([]);
  const [form] = Form.useForm<Draft>();
  const [scope] = Form.useForm<Scope>();
  const auth = Form.useWatch('auth', form);
  const issuer = Form.useWatch('issuer', form);
  const transport = Form.useWatch('transport', form);
  const wide = Form.useWatch('enterpriseWide', scope);
  const load = async () => setRows(await connectors.list());
  async function run(action: () => Promise<void>) {
    setLoading(true);
    setError('');
    try {
      await action();
    } catch (e) {
      if (denied(e)) {
        setLost(true);
        form.resetFields();
        setRows([]);
      } else if (e instanceof Error) {
        setError(e.message);
        message.error(e.message);
      }
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    let current = true;
    void connectors
      .list()
      .then(items => {
        if (current) setRows(items);
      })
      .catch(e => {
        if (!current) return;
        if (denied(e)) setLost(true);
        else setError('无法读取连接器，请检查网关配置后刷新');
      });
    return () => {
      current = false;
    };
  }, []);
  useEffect(() => {
    if (!publishing) return;
    let current = true;
    void listDepartments()
      .then(result => {
        if (current)
          setDepartments(
            result.items.filter(d => d.status === 'ACTIVE').map(d => ({ value: d.id, label: d.name + ' · ' + d.code }))
          );
      })
      .catch(() => {
        if (current) setError('无法读取部门，请稍后重试');
      });
    return () => {
      current = false;
    };
  }, [publishing]);
  const [search, setSearch] = useState('');
  useEffect(() => {
    if (!publishing || wide) return;
    let current = true;
    const timer = setTimeout(
      () =>
        void listPeople({ search: search || undefined, page: 1, pageSize: 50 })
          .then(page => {
            if (current) setEmployees(page.items.map(u => ({ value: u.id, label: u.name + ' · ' + u.login })));
          })
          .catch(() => {
            if (current) setError('无法读取员工，请重试');
          }),
      250
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [publishing, wide, search]);
  if (lost) return <Result status="403" title="连接器管理权限已失效" />;
  const bindings = rows.flatMap(row => row.publication.scope.bindings);
  function edit(row?: Row) {
    form.resetFields();
    setTools(row?.config?.tools ?? []);
    form.setFieldsValue(
      row
        ? { ...row.config, name: row.publication.name, alias: row.publication.alias, icon: row.publication.icon }
        : { transport: 'http', auth: 'oauth2', tools: [] }
    );
    setEditing(row ?? 'new');
  }
  function submit(mode: 'save' | 'diagnose' | 'preview') {
    void run(async () => {
      const data = await form.validateFields();
      if (editing && editing !== 'new') data.serverId = editing.publication.serverId;
      if (mode === 'save') {
        const saved = await connectors.save(data).catch(async failure => {
          await load();
          throw failure;
        });
        form.resetFields();
        setEditing(undefined);
        const latest = await connectors.list();
        setRows(latest);
        if (!latest.some(row => row.config && row.publication.serverId === saved.serverId))
          throw new Error('网关已响应，列表尚未查到配置，请刷新核对后再操作');
        message.success('已保存，可设置发布范围');
      } else {
        const names = await connectors.test(mode, data);
        if (mode === 'preview') setTools(names);
        message.success(mode === 'preview' ? '已读取 ' + names.length + ' 个工具' : '服务可访问');
      }
    });
  }
  function publish(row: Row, enabled: boolean) {
    void run(async () => {
      const values = enabled ? await scope.validateFields() : row.publication.scope;
      const data = {
        ...values,
        enabled,
        bindings: values.bindings ?? [],
        departments: values.enterpriseWide ? [] : (values.departments ?? []),
        employees: values.enterpriseWide ? [] : (values.employees ?? [])
      };
      if (enabled && !data.enterpriseWide && !data.departments.length && !data.employees.length)
        throw new Error('请选择部门或员工');
      const result = await connectors.publish(row.publication.serverId, data).catch(async failure => {
        await load();
        throw failure;
      });
      setRows(old => old.map(r => (r.publication.serverId === result.serverId ? { ...r, publication: result } : r)));
      message.success(enabled ? '已发布' : '已停用');
      setPublishing(undefined);
    });
  }
  return (
    <Card
      title="MCP 连接器"
      extra={
        <Space>
          <Button onClick={() => void run(load)}>刷新</Button>
          <Button type="primary" onClick={() => edit()}>
            新增连接器
          </Button>
        </Space>
      }
    >
      {error && <Alert type="error" showIcon title={error} />}
      <Table<Row>
        rowKey={r => r.publication.serverId}
        loading={loading}
        dataSource={rows}
        columns={[
          {
            title: '连接器',
            render: (_, r) => (
              <Space>
                <Avatar shape="square" src={r.publication.icon}>
                  {r.publication.name[0]}
                </Avatar>
                <div>
                  {r.publication.name}
                  <br />
                  <Typography.Text type="secondary">{r.publication.alias}</Typography.Text>
                </div>
              </Space>
            )
          },
          { title: '服务类型', render: (_, r) => (r.config ? transports[r.config.transport] : '网关配置缺失') },
          { title: '认证方式', render: (_, r) => (r.config ? authTypes[r.config.auth] : '—') },
          {
            title: '发布状态',
            render: (_, r) => (
              <Tag color={r.publication.syncPending ? 'orange' : r.publication.scope.enabled ? 'green' : 'default'}>
                {r.publication.syncPending ? '权限待同步' : r.publication.scope.enabled ? '已启用' : '未发布'}
              </Tag>
            )
          },
          {
            title: '操作',
            render: (_, r) => (
              <Space>
                {r.publication.syncPending && (
                  <Button
                    type="link"
                    onClick={() =>
                      run(async () => {
                        await connectors.publish(r.publication.serverId, r.publication.scope);
                        await load();
                      })
                    }
                  >
                    重试同步
                  </Button>
                )}
                <Button
                  type="link"
                  disabled={!r.config || r.publication.scope.enabled || r.publication.syncPending}
                  onClick={() => edit(r)}
                >
                  编辑
                </Button>
                <Button
                  type="link"
                  disabled={!r.config}
                  onClick={() => {
                    scope.resetFields();
                    scope.setFieldsValue(r.publication.scope);
                    setPublishing(r);
                  }}
                >
                  {r.publication.scope.enabled ? '调整范围' : '发布'}
                </Button>
                {r.publication.scope.enabled ? (
                  <Popconfirm title="停用后员工将无法调用此连接器，保留已有授权。" onConfirm={() => publish(r, false)}>
                    <Button type="link" danger>
                      停用
                    </Button>
                  </Popconfirm>
                ) : (
                  <Popconfirm
                    title="从网关永久删除此连接器及其配置？"
                    onConfirm={() =>
                      run(async () => {
                        await connectors.remove(r.publication.serverId);
                        await load();
                      })
                    }
                  >
                    <Button type="link" danger>
                      删除
                    </Button>
                  </Popconfirm>
                )}
              </Space>
            )
          }
        ]}
      />
      <Drawer
        forceRender
        title={editing === 'new' ? '新增连接器' : '编辑连接器'}
        open={!!editing}
        size={580}
        onClose={() => {
          form.resetFields();
          setEditing(undefined);
        }}
        extra={
          <Button loading={loading} type="primary" onClick={() => submit('save')}>
            保存
          </Button>
        }
      >
        <Form layout="vertical" form={form} preserve={false}>
          <Form.Item name="name" label="名称" rules={required}>
            <Input maxLength={128} />
          </Form.Item>
          <Form.Item
            name="alias"
            label="别名"
            rules={[
              ...required,
              { pattern: /^[a-z][a-z0-9_]{1,63}$/, message: '使用小写字母开头的 2 至 64 位小写英文、数字或下划线' }
            ]}
          >
            <Input disabled={editing !== 'new'} />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea maxLength={1000} />
          </Form.Item>
          <Form.Item name="icon" label="图标地址" rules={[endpoint]}>
            <Input />
          </Form.Item>
          <Form.Item name="transport" label="服务类型" rules={required}>
            <Select options={options(transports)} />
          </Form.Item>
          <Form.Item
            name="url"
            label={transport === 'openapi' ? 'OpenAPI 文档地址' : 'MCP 服务地址'}
            rules={[...required, endpoint]}
          >
            <Input placeholder="https://example.org/mcp" />
          </Form.Item>
          <Form.Item name="auth" label="认证方式" rules={required}>
            <Select options={options(authTypes)} />
          </Form.Item>
          {auth === 'oauth2' && (
            <>
              <Form.Item label="Client ID" name="clientId">
                <Input autoComplete="off" />
              </Form.Item>
              <Form.Item label="Scopes" name="scopes">
                <Select mode="tags" tokenSeparators={[' ', ',']} />
              </Form.Item>
              <Form.Item
                name="issuer"
                label="授权服务器标识（Issuer）"
                rules={[endpoint]}
                extra="请照填服务元数据中的 issuer，保留路径。填写后由该服务发现两个端点。更改标识会清除原客户端绑定。"
              >
                <Input placeholder="https://example.org/oauth" />
              </Form.Item>
              <Form.Item name="authorizationUrl" label="授权端点" rules={[endpoint]}>
                <Input disabled={!!issuer} placeholder={issuer ? '由 Issuer 发现' : '留空自动发现'} />
              </Form.Item>
              <Form.Item name="tokenUrl" label="令牌端点" rules={[endpoint]}>
                <Input disabled={!!issuer} placeholder={issuer ? '由 Issuer 发现' : '留空自动发现'} />
              </Form.Item>
            </>
          )}
          {auth && auth !== 'none' && (
            <Form.Item
              name="secret"
              label={auth === 'oauth2' ? 'Client Secret' : '静态令牌'}
              rules={auth === 'bearer_token' ? required : []}
              extra="密钥不会回显。编辑时请重新填写服务需要的凭据。"
            >
              <Input.Password autoComplete="new-password" />
            </Form.Item>
          )}
          <Space>
            <Button loading={loading} onClick={() => submit('diagnose')}>
              诊断连接
            </Button>
            <Button loading={loading} onClick={() => submit('preview')}>
              预览工具
            </Button>
          </Space>
          <Form.Item name="tools" label="允许的工具" extra="留空允许全部工具。可从预览结果选择或直接输入名称。">
            <Select mode="tags" options={tools.map(t => ({ value: t }))} />
          </Form.Item>
        </Form>
      </Drawer>
      <Drawer
        forceRender
        title={'发布 ' + (publishing?.publication.name ?? '')}
        open={!!publishing}
        size={640}
        onClose={() => setPublishing(undefined)}
        extra={
          <Button type="primary" loading={loading} onClick={() => publishing && publish(publishing, true)}>
            确认发布
          </Button>
        }
      >
        <Form form={scope} layout="vertical">
          <Form.Item name="enterpriseWide" valuePropName="checked" label="全企业可用">
            <Switch />
          </Form.Item>
          {!wide && (
            <>
              <Form.Item name="departments" label="部门（含下级）">
                <Select mode="multiple" showSearch optionFilterProp="label" options={departments} />
              </Form.Item>
              <Form.Item name="employees" label="指定员工">
                <Select
                  mode="multiple"
                  showSearch
                  filterOption={false}
                  onSearch={setSearch}
                  options={employees}
                  placeholder="搜索员工姓名或账号"
                />
              </Form.Item>
            </>
          )}
          <Typography.Title level={5}>绑定插件应用（可选）</Typography.Title>
          <Form.List name="bindings">
            {(fields, { add, remove }) => (
              <>
                {fields.map(field => (
                  <Space key={field.key} align="start">
                    {(['marketplaceId', 'pluginId', 'appId'] as const).map((name, i) => (
                      <Form.Item
                        key={name}
                        name={[field.name, name]}
                        label={['市场标识', '插件 ID', '应用 ID'][i]}
                        rules={required}
                      >
                        <AutoComplete
                          options={Array.from(new Set(bindings.map(binding => binding[name])), value => ({ value }))}
                          filterOption={(query, option) => String(option?.value).includes(query)}
                          placeholder="输入或选择已有标识"
                        />
                      </Form.Item>
                    ))}
                    <Button type="link" danger onClick={() => remove(field.name)}>
                      移除
                    </Button>
                  </Space>
                ))}
                <Button onClick={() => add()}>添加绑定</Button>
              </>
            )}
          </Form.List>
        </Form>
      </Drawer>
    </Card>
  );
}
export default function ManagedMcpPage() {
  const identity = useEnterpriseStore(s => s.identity);
  const generation = useEnterpriseStore(s => s.generation);
  if (identity?.role !== 'ENTERPRISE_ADMIN' || identity.purpose !== 'NORMAL' || identity.state !== 'ACTIVE')
    return <Result status="403" title="无连接器管理权限" />;
  return <Manager key={generation} />;
}
