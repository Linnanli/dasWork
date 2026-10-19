import { test, expect, command, Enterprise, password } from '../fixtures/enterprise.js';

function flatten(routes: any[], parent = ''): string[] {
  return routes.flatMap(route => {
    const path = route.path.startsWith('/') ? route.path : parent + '/' + route.path;
    return [path, ...flatten(route.children ?? [], path)];
  });
}

test('部门管理员导航、独立范围与全部写入门禁', async ({ admin, deployment }) => {
  const inside = await admin.department('ENTRY-A');
  const child = await admin.department('ENTRY-A1', { parentId: inside.id });
  const outside = await admin.department('ENTRY-B');
  const visible = await admin.person('entry.visible', inside.id);
  const descendant = await admin.person('entry.child', child.id);
  const hidden = await admin.person('entry.hidden', outside.id, { name: '范围外员工' });
  let manager = await admin.person('entry.manager', outside.id);
  const delivered = await admin.post(`/enterprise/deliveries/${manager.deliveryId}/claim`, {});
  const limited = await admin.login(manager.login, delivered.items[0].credential);
  await limited.get('/enterprise/navigation', 403);
  const changed = await limited.post('/enterprise/auth/change-password', { password, confirmPassword: password, commandId: command().commandId });
  const employee = new Enterprise(deployment, changed.token);
  await employee.get('/enterprise/navigation', 403);
  manager = await admin.get('/enterprise/people/' + manager.id);
  await admin.api('PUT', `/enterprise/people/${manager.id}/role`, command({ expectedVersion: manager.version, role: 'DEPARTMENT_ADMIN', managementScopes: [{ departmentId: inside.id, includeChildren: true }] }));
  await employee.get('/enterprise/auth/me', 401);
  const scoped = await admin.login(manager.login);
  const navigation = await scoped.get('/enterprise/navigation');
  expect(flatten(navigation.routes)).toEqual(['/system', '/system/user']);
  expect(navigation.routes[0].children[0].component).toBe('system/user/index');
  expect(navigation.userInfo.permissions.sort()).toEqual(['system:user:list', 'system:user:query']);
  expect((await scoped.get('/enterprise/people?pageSize=100')).items.map((person: any) => person.id).sort()).toEqual([visible.id, descendant.id].sort());
  expect((await scoped.get(`/enterprise/people?departmentId=${inside.id}&includeChildren=false`)).items.map((person: any) => person.id)).toEqual([visible.id]);
  for (const person of [visible, descendant]) expect((await scoped.get('/enterprise/people/' + person.id)).id).toBe(person.id);
  const forbidden = await scoped.get('/enterprise/people/' + hidden.id, 404);
  expect(forbidden.data).toBeUndefined(); expect(JSON.stringify(forbidden).includes('范围外员工')).toBe(false);
  await scoped.get('/enterprise/people?departmentId=' + outside.id, 404);
  await scoped.get('/enterprise/post-options?departmentId=' + outside.id, 404);
  expect((await scoped.get('/enterprise/departments')).items.some((dept: any) => dept.id === outside.id)).toBe(false);
  for (const path of ['/system/user/list', '/system/user/' + visible.id, '/system/dept/treeselect', '/system/menu/list', '/system/dict/type/list']) await scoped.get(path, 403);
  expect((await scoped.get('/enterprise/profile')).id).toBe(manager.id);
  await scoped.get('/monitor/online');
  const before = await admin.get('/enterprise/people/' + visible.id);
  const payload = command({ expectedVersion: before.version, name: '不应写入', departmentId: inside.id, state: 'DISABLED', confirmationLogin: before.login, role: 'ENTERPRISE_ADMIN' });
  const targets = [
    ['POST', '/enterprise/people'], ['PUT', '/enterprise/people/' + visible.id], ['DELETE', '/enterprise/people/' + visible.id],
    ['POST', `/enterprise/people/${visible.id}/status`], ['PUT', `/enterprise/people/${visible.id}/role`],
    ['POST', `/enterprise/people/${visible.id}/credentials`], ['POST', '/enterprise/departments'], ['POST', '/enterprise/people/delete']
  ];
  for (const [method, path] of targets) await scoped.api(method, path, payload, 403);
  expect(await admin.get('/enterprise/people/' + visible.id)).toEqual(before);
});

test('原部门服务维护祖级、丰富字段、缓存与范围撤销', async ({ admin, deployment }) => {
  const root = (await admin.get('/enterprise/departments')).items.find((dept: any) => dept.isRoot);
  const a = await admin.department('BASE-A'), b = await admin.department('BASE-B');
  let child = await admin.department('BASE-C', { parentId: a.id });
  let grand = await admin.department('BASE-G', { parentId: child.id });
  expect(await deployment.sql(`select ancestors from sys_dept where dept_id=${grand.id}`)).toBe(`0,${root.id},${a.id},${child.id}`);
  const member = await admin.person('base.member', grand.id);
  grand = await admin.api('PUT', '/enterprise/departments/' + grand.id, command({ expectedVersion: grand.version, name: grand.name, leader: member.id, deptCategory: '保留类别' }));
  await admin.get('/system/dept/' + grand.id);
  let manager = await admin.person('base.manager', a.id);
  await admin.activate(manager);
  manager = await admin.get('/enterprise/people/' + manager.id);
  await admin.api('PUT', `/enterprise/people/${manager.id}/role`, command({ expectedVersion: manager.version, role: 'DEPARTMENT_ADMIN', managementScopes: [{ departmentId: a.id, includeChildren: true }] }));
  const scoped = await admin.login(manager.login);
  expect((await scoped.get(`/enterprise/people?departmentId=${child.id}&includeChildren=true`)).total).toBe(1);
  child = await admin.api('PUT', '/enterprise/departments/' + child.id, command({ expectedVersion: child.version, name: child.name, parentId: b.id }));
  const moved = (await admin.get('/enterprise/departments')).items.find((item: any) => item.id === grand.id);
  expect(moved).toMatchObject({ version: grand.version + 1, leader: member.id, deptCategory: '保留类别' });
  const ancestors = `0,${root.id},${b.id},${child.id}`;
  expect(await deployment.sql(`select ancestors from sys_dept where dept_id=${grand.id}`)).toBe(ancestors);
  expect((await admin.get('/system/dept/' + grand.id)).ancestors).toBe(ancestors);
  await scoped.get('/enterprise/people', 401);
  await (await admin.login(manager.login)).get('/enterprise/people/' + member.id, 404);
  expect(await deployment.sql(`select dept_id from enterprise_management_scope where user_id=${manager.id}`)).toBe(a.id);
  const disabled = await admin.post(`/enterprise/departments/${b.id}/status`, command({ expectedVersion: b.version, status: 'DISABLED' }));
  child = await admin.api('PUT', '/enterprise/departments/' + child.id, command({ expectedVersion: child.version, name: '停用祖级下编辑', deptCategory: '' }));
  expect(disabled.status).toBe('DISABLED'); expect(child.deptCategory).toBeNull();
  await admin.post('/enterprise/people', command({ login: 'base.disabled.parent', name: '禁止分配', departmentId: grand.id }), 400);
  expect((await admin.get('/enterprise/people?login=base.disabled.parent')).total).toBe(0);
  child = await admin.api('PUT', '/enterprise/departments/' + child.id, command({ expectedVersion: child.version, name: '移回企业根部门', parentId: null }));
  expect(await deployment.sql(`select ancestors from sys_dept where dept_id=${grand.id}`)).toBe(`0,${root.id},${child.id}`);
  const current = (await admin.get('/enterprise/departments')).items.find((item: any) => item.id === grand.id);
  grand = await admin.api('PUT', '/enterprise/departments/' + grand.id, command({ expectedVersion: current.version, name: grand.name, leader: null, deptCategory: '' }));
  expect(grand.leader).toBeNull(); expect(grand.deptCategory).toBeNull();
  await admin.api('DELETE', '/enterprise/departments/' + child.id, command({ expectedVersion: child.version }), 409);
  const blank = await admin.department('BASE-EMPTY');
  await admin.api('DELETE', '/enterprise/departments/' + blank.id, command({ expectedVersion: blank.version }));
  await admin.get('/system/dept/' + blank.id);
  expect(await deployment.sql(`select del_flag from sys_dept where dept_id=${blank.id}`)).not.toBe('0');
  expect(await deployment.sql('select count(*) from sys_user_role r left join sys_user u on u.user_id=r.user_id where u.user_id is null')).toBe('0');
});
