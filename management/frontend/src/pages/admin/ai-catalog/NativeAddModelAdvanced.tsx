import { Alert, Button, DatePicker, Form, Input, InputNumber, Select, Space, Switch } from 'antd';
import { getNativeAddModelAdvanced } from '@/api/enterprise/nativeCatalog';
import { jsonObject, tokenPrices, type AddModelValues } from './nativeAddModel';
import { useAiRead } from './useAiRead';

const optionList = (values?: string[]) => values?.map(value => ({ value, label: value }));
const jsonRule = {
  validator: async (_: unknown, value?: string) => {
    try {
      jsonObject(value);
    } catch {
      throw new Error('请输入有效的 JSON 对象');
    }
  }
};

export default function NativeAddModelAdvanced() {
  const catalogs = useAiRead('add-model-advanced', getNativeAddModelAdvanced);
  const form = Form.useFormInstance<AddModelValues>();
  const pricing = Form.useWatch(['advanced', 'customPricing'], form);
  const pricingModel = Form.useWatch(['advanced', 'pricingModel'], form) ?? 'per_token';
  const cacheControl = Form.useWatch(['advanced', 'cacheControl'], form);
  const ptu = Form.useWatch(['advanced', 'ptuCount'], form);
  const priceRule = {
    validator: async (_: unknown, value?: number | null) => {
      if (value == null) return;
      if (value < 0) throw new Error('价格须大于或等于 0');
      if (ptu != null && value !== 0) throw new Error('采用 PTU 计费时，用量报价须为 0 或留空');
    }
  };
  return (
    <>
      {catalogs.error && (
        <Alert showIcon type="warning" title={catalogs.error}
          action={<Button onClick={() => void catalogs.refresh()}>重新读取选项</Button>} />
      )}
      <Form.Item name={['advanced', 'customPricing']} label="自定义报价" valuePropName="checked">
        <Switch />
      </Form.Item>
      <Form.Item name={['advanced', 'vector_store_ids']} label="知识库">
        <Select mode="multiple" showSearch={{ optionFilterProp: 'label' }} options={catalogs.data?.vectorStores}
          loading={catalogs.loading} placeholder="选择现有知识库" />
      </Form.Item>
      <Form.Item name={['advanced', 'guardrails']} label="Guardrails">
        <Select mode="tags" options={optionList(catalogs.data?.guardrails)} loading={catalogs.loading} />
      </Form.Item>
      <Form.Item name={['advanced', 'tags']} label="标签">
        <Select mode="tags" options={optionList(catalogs.data?.tags)} loading={catalogs.loading} />
      </Form.Item>
      {catalogs.data?.ptuCostAttribution && (
        <>
          <Form.Item name={['advanced', 'ptuCount']} label="PTU 数量"
            dependencies={[[ 'advanced', 'ptuRate' ]]}
            rules={[{
              validator: async (_, value?: number | null) => {
                if ((value == null) !== (form.getFieldValue(['advanced', 'ptuRate']) == null))
                  throw new Error('PTU 数量和每小时价格需要同时填写');
              }
            }]}
          >
            <InputNumber min={1} max={1_000_000} precision={0} />
          </Form.Item>
          <Form.Item name={['advanced', 'ptuRate']} label="每 PTU 每小时价格"
            dependencies={[[ 'advanced', 'ptuCount' ]]}
            rules={[{ required: ptu != null, message: '请填写每小时价格' }]}
          >
            <InputNumber min={0} max={1_000_000} />
          </Form.Item>
          <Form.Item name={['advanced', 'ptuFrom']} label="PTU 生效时间（UTC）"
            rules={[{ required: ptu != null, message: '请填写生效时间' }]}>
            <DatePicker showTime />
          </Form.Item>
          <Form.Item name={['advanced', 'ptuTo']} label="PTU 结束时间（UTC）"
            dependencies={[[ 'advanced', 'ptuFrom' ]]}
            rules={[{
              validator: async (_, end) => {
                const start = form.getFieldValue(['advanced', 'ptuFrom']);
                if (start && end && !end.isAfter(start)) throw new Error('结束时间须晚于生效时间');
              }
            }]}
          >
            <DatePicker showTime />
          </Form.Item>
        </>
      )}
      {pricing && (
        <>
          <Form.Item name={['advanced', 'pricingModel']} label="报价方式" initialValue="per_token">
            <Select options={[
              { value: 'per_token', label: '按 token' },
              { value: 'per_second', label: '按秒' }
            ]} />
          </Form.Item>
          {pricingModel === 'per_token' ? tokenPrices.map(([key, label]) => (
            <Form.Item key={key} name={['advanced', key]} label={label} rules={[priceRule]}>
              <InputNumber min={0} placeholder={key === 'cache_read_input_token_cost' ? '默认取输入价格' : undefined}
                style={{ width: '100%' }} />
            </Form.Item>
          )) : (
            <Form.Item name={['advanced', 'input_cost_per_second']} label="每秒价格" rules={[priceRule]}>
              <InputNumber min={0} style={{ width: '100%' }} />
            </Form.Item>
          )}
        </>
      )}
      <Form.Item name={['advanced', 'use_in_pass_through']} label="用于透传路由" valuePropName="checked">
        <Switch />
      </Form.Item>
      <Form.Item name={['advanced', 'kubernetes_pod_discovery']} label="Kubernetes Pod 发现" valuePropName="checked">
        <Switch />
      </Form.Item>
      <Form.Item name={['advanced', 'cacheControl']} label="缓存控制注入点" valuePropName="checked">
        <Switch />
      </Form.Item>
      {cacheControl && (
        <Form.List name={['advanced', 'cache_control_injection_points']} initialValue={[{ location: 'message' }]}>
          {(fields, { add, remove }) => (
            <>
              {fields.map(({ key, name }) => (
                <Space key={key} align="baseline" wrap>
                  <Form.Item name={[name, 'location']} label="类型"><Input disabled style={{ width: 100 }} /></Form.Item>
                  <Form.Item name={[name, 'role']} label="消息角色">
                    <Select allowClear options={optionList(['user', 'system', 'assistant'])} style={{ width: 120 }} />
                  </Form.Item>
                  <Form.Item name={[name, 'index']} label="消息位置"><InputNumber precision={0} /></Form.Item>
                  {fields.length > 1 && <Button onClick={() => remove(name)}>移除</Button>}
                </Space>
              ))}
              <Form.Item><Button onClick={() => add({ location: 'message' })}>添加注入点</Button></Form.Item>
            </>
          )}
        </Form.List>
      )}
      <Form.Item name={['advanced', 'litellmExtra']} label="LiteLLM 参数" rules={[jsonRule]}>
        <Input.TextArea rows={4} placeholder={'{ "rpm": 100, "timeout": 30 }'} />
      </Form.Item>
      <Form.Item name={['advanced', 'modelInfo']} label="模型信息" rules={[jsonRule]}>
        <Input.TextArea rows={4} placeholder={'{ "mode": "chat" }'} />
      </Form.Item>
    </>
  );
}
