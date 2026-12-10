import type { FormInstance } from 'antd';

export async function validated<T>(form: FormInstance<T>, fields?: Parameters<FormInstance<T>['validateFields']>[0]) {
  try {
    return fields ? await form.validateFields(fields) : await form.validateFields();
  } catch (error) {
    const first = (error as { errorFields?: Array<{ name: Parameters<FormInstance<T>['scrollToField']>[0] }> })
      .errorFields?.[0];
    if (first) form.scrollToField(first.name, { focus: true });
    return undefined;
  }
}

export const sourceLabels: Record<string, string> = {
  DB: '数据库',
  CONFIG: '配置文件',
  DRAFT: '草稿',
  NOT_VISIBLE: '网关暂不可见',
  UNKNOWN: '来源待确认'
};
