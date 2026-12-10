import { randomUUID } from 'node:crypto';
import { test, expect } from '../fixtures/enterprise.js';

const rows = (value: any): any[] => Array.isArray(value) ? value : value.rows ?? value.records ?? [];
const titles = (routes: any[]): string[] => routes.flatMap(route => [route.meta?.title, ...titles(route.children ?? [])]);

test('原字典、参数和菜单 CRUD 仍由真实模板服务执行', async ({ admin }) => {
  const suffix = randomUUID().slice(0, 8);
  const dictType = 'test_' + suffix;
  await admin.post('/system/dict/type', { dictName: '框架测试字典', dictType });
  const dictionary = rows(await admin.get('/system/dict/type/list?dictType=' + dictType)).find(item => item.dictType === dictType);
  expect(dictionary).toBeDefined();
  await admin.api('PUT', '/system/dict/type', { ...dictionary, dictName: '修改后的字典' });
  expect((await admin.get('/system/dict/type/' + dictionary.dictId)).dictName).toBe('修改后的字典');
  await admin.api('DELETE', '/system/dict/type/' + dictionary.dictId);
  expect(rows(await admin.get('/system/dict/type/list?dictType=' + dictType))).toEqual([]);

  const configKey = 'test.' + suffix;
  await admin.post('/system/config', { configName: '测试参数', configKey, configValue: 'first', configType: 'N' });
  const config = rows(await admin.get('/system/config/list?configKey=' + configKey)).find(item => item.configKey === configKey);
  expect(config).toBeDefined();
  await admin.api('PUT', '/system/config', { ...config, configValue: 'second' });
  expect(await admin.get('/system/config/configKey/' + configKey)).toBe('second');
  await admin.api('DELETE', '/system/config/' + config.configId);
  expect(rows(await admin.get('/system/config/list?configKey=' + configKey))).toEqual([]);

  const menu = { parentId: 0, menuName: '测试菜单' + suffix, orderNum: 90, menuType: 'C', path: 'test-' + suffix,
    component: 'system/config/index', isFrame: 'N', isCache: 'N', visible: '0', status: '0' };
  await admin.post('/system/menu', menu);
  const created = rows(await admin.get('/system/menu/list')).find(item => item.menuName === menu.menuName);
  expect(created).toBeDefined();
  await admin.api('PUT', '/system/menu', { ...menu, menuId: created.menuId, menuName: menu.menuName + '修改' });
  expect(titles((await admin.get('/enterprise/navigation')).routes)).toContain(menu.menuName + '修改');
  await admin.api('DELETE', '/system/menu/' + created.menuId);
  expect(titles((await admin.get('/enterprise/navigation')).routes)).not.toContain(menu.menuName + '修改');
});

test('旧业务写入旁路关闭，SSE 使用请求头认证，退出后原模块拒绝访问', async ({ admin, deployment }) => {
  for (const [method, path] of [['PUT', '/system/user/resetPwd'], ['PUT', '/system/user/changeStatus'],
    ['POST', '/system/user/importData'], ['DELETE', '/system/user/1'], ['PUT', '/system/dept'],
    ['POST', '/system/role'], ['PUT', '/system/role/authUser/selectAll']]) {
    expect((await admin.api(method, path, {}, 404)).errorCode).toBe('TEMPLATE_API_DISABLED');
  }
  const response = await fetch(deployment.baseURL + '/api/resource/message', {
    headers: { Authorization: 'Bearer ' + admin.token, clientid: 'enterprise-web', Accept: 'text/event-stream' },
    signal: AbortSignal.timeout(15_000)
  });
  try {
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
  } finally { await response.body?.cancel(); }
  await admin.post('/enterprise/auth/logout', {});
  await admin.get('/system/config/list', 401);
});
