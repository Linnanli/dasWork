import { Alert, Button, Collapse, Descriptions, Form, Input, Select, Space, Switch } from 'antd';
import { useRef, useState } from 'react';
import {
  getRetrySettings,
  readModelStorage,
  updateModelStorage,
  type ModelStorage,
  readPriceSource,
  reloadPriceSource,
  saveRetrySettings,
  type PriceReceipt,
  type PriceSource,
  type RetrySettings
} from '@/api/enterprise/modelCredentialCatalog';
import { getNativeRetrySettings, saveNativeRetrySettings } from '@/api/enterprise/nativeCatalog';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiEditorModal from './AiEditorModal';
import { validated } from './catalogForm';
import { useAiRead } from './useAiRead';

const fields = [
  ['DefaultRetries', '通用次数'],
  ['TimeoutErrorRetries', '超时'],
  ['RateLimitErrorRetries', '限流'],
  ['InternalServerErrorRetries', '上游内部错误'],
  ['ServiceUnavailableErrorRetries', '服务不可用'],
  ['BadRequestErrorRetries', '请求参数'],
  ['AuthenticationErrorRetries', '认证'],
  ['NotFoundErrorRetries', '资源不存在'],
  ['ContentPolicyViolationErrorRetries', '内容策略']
];

function useWrite() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const running = useRef(false);
  const invalidate = useAiAccess();
  const generation = useEnterpriseStore(state => state.generation);
  const send = async <T,>(write: () => Promise<T>, finish: (value: T) => void) => {
    if (running.current || !aiSessionCurrent(generation)) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const value = await write();
      if (aiSessionCurrent(generation)) finish(value);
    } catch (failure) {
      if (!aiSessionCurrent(generation)) return;
      if (denied(failure)) invalidate();
      else setError(errorText(failure));
    } finally {
      running.current = false;
      if (aiSessionCurrent(generation)) setBusy(false);
    }
  };
  return { busy, error, send };
}

type Common = { onClose: () => void };
type ReadState = { error?: string; refresh: () => Promise<void> };

function ReadNotice({ error, refresh }: ReadState) {
  return error ? (
    <Alert type="error" title={error} action={<Button onClick={() => void refresh()}>重新读取</Button>} />
  ) : (
    <span role="status">正在读取网关配置</span>
  );
}

export function CatalogRetryEditor({ id, onClose, onSaved }: Common & { id?: string; onSaved: () => void }) {
  const load = () => id ? getNativeRetrySettings(id) : getRetrySettings();
  const read = useAiRead('catalog-retry:' + (id ?? 'global'), load);
  const [base, setBase] = useState<RetrySettings>();
  const [updated, setUpdated] = useState(false);
  const { busy, error, send } = useWrite();
  const current = base ?? read.data;
  const [form] = Form.useForm<{ custom: boolean; values?: Record<string, string | undefined> }>();
  const custom = Form.useWatch('custom', form) ?? current?.custom;
  const [dirty, setDirty] = useState(false);
  const apply = (value: RetrySettings) => {
    setBase(value);
    form.setFieldsValue({
      custom: value.custom,
      values: Object.fromEntries(
        fields.map(([key]) => [key, value.policy[key] === undefined ? '' : String(value.policy[key])])
      )
    });
    setDirty(false);
  };
  const activateForm = (key: string, label: string) => (
    <Form.Item
      key={key}
      name={['values', key]}
      label={label}
      extra={id && current ? `全局设置 ${current.global[key] ?? '未单独设置'}` : undefined}
      rules={[
        {
          validator: (_, value) =>
            !value || (/^(0|[1-9][0-9]*)$/.test(value) && Number(value) <= 2147483647)
              ? Promise.resolve()
              : Promise.reject(new Error('请输入非负整数'))
        }
      ]}
    >
      <Input inputMode="numeric" placeholder="留空表示未单独设置" />
    </Form.Item>
  );
  const submit = async () => {
    const values = await validated(form);
    if (!current || !values) return;
    const changes: Record<string, number | null> = {};
    for (const [key] of fields) {
      const raw = values.values?.[key];
      if (raw === undefined) continue;
      const desired = raw === '' ? null : Number(raw);
      if (desired !== (current.policy[key] ?? null)) changes[key] = desired;
    }
    const data = { revision: current.revision, custom: id ? values.custom : true, changes };
    await send(
      () => id ? saveNativeRetrySettings(id, data) : saveRetrySettings(data),
      value => {
        apply(value);
        setUpdated(true);
        onSaved();
      }
    );
  };
  return (
    <AiEditorModal
      title={id ? '重试设置' : '全局重试设置'}
      width={570}
      closeLabel="关闭"
      onClose={onClose}
      dirty={dirty}
      confirmLoading={busy}
      footer={
        current?.editable && (
          <Button type="primary" loading={busy} onClick={() => void submit()}>
            保存重试设置
          </Button>
        )
      }
    >
      {!current ? (
        <ReadNotice {...read} />
      ) : (
        <>
          <Descriptions
            size="small"
            column={1}
            items={[
              { key: 'group', label: '模型组', children: current.modelGroup ?? '当前网关' },
              { key: 'count', label: '生效范围', children: '影响 ' + current.deployments + ' 个部署' },
              { key: 'base', label: '网关默认额外重试', children: current.defaultRetries }
            ]}
          />
          {!current.editable && <Alert type="info" title="当前会话没有整个模型组的管理权限" />}
          {error && (
            <Alert
              type="error"
              title={error}
              action={
                <Button disabled={busy} onClick={() => void send(load, apply)}>
                  重新读取当前策略
                </Button>
              }
            />
          )}
          {updated && !error && <Alert type="success" title="已回读网关重试策略" />}
          <Form
            form={form}
            layout="vertical"
            disabled={busy || !current.editable}
            onValuesChange={() => {
              setDirty(true);
              setUpdated(false);
            }}
            initialValues={{
              custom: current.custom,
              values: Object.fromEntries(Object.entries(current.policy).map(([key, value]) => [key, String(value)]))
            }}
          >
            {id && (
              <Form.Item name="custom" label="策略来源">
                <Select
                  options={[
                    { value: false, label: '跟随全局' },
                    { value: true, label: '本组自定义' }
                  ]}
                />
              </Form.Item>
            )}
            <Alert type="info" title="次数表示首次请求之外的尝试上限。填 0 显式关闭重试，留空由网关策略决定。" />
            {(!id || custom) && (
              <>
                {fields.slice(0, 5).map(([key, label]) => activateForm(key, label))}
                <Collapse
                  items={[
                    {
                      key: 'advanced',
                      label: '其他失败类型',
                      children: (
                        <Space direction="vertical" style={{ width: '100%' }}>
                          {fields.slice(5).map(([key, label]) => activateForm(key, label))}
                        </Space>
                      )
                    }
                  ]}
                />
              </>
            )}
          </Form>
        </>
      )}
    </AiEditorModal>
  );
}

export function CatalogPriceEditor({ onClose }: Common) {
  const read = useAiRead<PriceSource>('catalog-price-source', readPriceSource);
  const { busy, error, send } = useWrite();
  const [receipt, setReceipt] = useState<PriceReceipt>();
  const source = read.data?.catalog;
  return (
    <AiEditorModal
      title="重新加载价格数据"
      closeLabel={receipt ? '完成' : '取消'}
      onClose={onClose}
      confirmLoading={busy}
      footer={
        source &&
        !receipt && (
          <Button
            type="primary"
            loading={busy}
            disabled={!read.data?.canReload}
            onClick={() => void send(() => reloadPriceSource(source.revision), setReceipt)}
          >
            确认重载
          </Button>
        )
      }
    >
      {source ? (
        <>
          <Descriptions
            size="small"
            column={1}
            items={[
              { key: 'gateway', label: '网关', children: '当前管理网关' },
              { key: 'source', label: '目录来源', children: source.localOnly ? '强制使用本地目录' : source.source },
              { key: 'revision', label: '目录版本', children: source.revision },
              { key: 'loaded', label: '上次加载', children: source.loadedAt ?? '暂无时间' },
              { key: 'count', label: '目录条目', children: source.count }
            ]}
          />
          {!read.data?.canReload && <Alert type="info" title="重载需要网关管理权限及强制本地目录配置" />}
        </>
      ) : (
        <ReadNotice {...read} />
      )}
      {error && (
        <Alert type="error" title={error} action={<Button onClick={() => void read.refresh()}>重读目录信息</Button>} />
      )}
      {receipt && (
        <Alert
          type="success"
          title="本地价格目录已重新加载"
          description={'版本 ' + receipt.revision + ' · ' + receipt.timestamp + ' · ' + receipt.modelsCount + ' 条'}
        />
      )}
    </AiEditorModal>
  );
}

export function CatalogStorageEditor({ onClose }: Common) {
  const read = useAiRead<ModelStorage>('catalog-model-storage', readModelStorage);
  const { busy, error, send } = useWrite();
  const [desired, setDesired] = useState<boolean>();
  const [receipt, setReceipt] = useState<ModelStorage>();
  const value = receipt ?? read.data;
  return (
    <AiEditorModal
      title="模型存储设置"
      closeLabel="关闭"
      onClose={onClose}
      confirmLoading={busy}
      dirty={desired !== undefined && desired !== value?.storedInDatabase}
      footer={
        value?.editable && (
          <Button
            type="primary"
            loading={busy}
            disabled={desired === undefined || desired === value.storedInDatabase}
            onClick={() => void send(() => updateModelStorage(desired!), setReceipt)}
          >
            保存
          </Button>
        )
      }
    >
      {value ? (
        <Space orientation="vertical">
          <span>配置来源 {value.source}</span>
          <Space>
            <span>在网关数据库管理模型</span>
            <Switch
              aria-label="在网关数据库管理模型"
              checked={desired ?? value.storedInDatabase}
              disabled={!value.editable || busy}
              onChange={setDesired}
            />
          </Space>
          {!value.editable && <Alert type="info" title="此设置由网关部署配置管理，或当前会话没有整网关权限" />}
        </Space>
      ) : (
        <ReadNotice {...read} />
      )}
      {error && <Alert type="error" title={error} />}
      {receipt && <Alert type="success" title="已回读模型存储设置" />}
    </AiEditorModal>
  );
}
