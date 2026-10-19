import { test, expect, command, type Enterprise } from '../fixtures/enterprise.js';

const current = async (admin: Enterprise, id: string) => (await admin.get('/enterprise/departments')).items.find((dept: any) => dept.id === id);
const move = (admin: Enterprise, dept: any, parent: any) => admin.api('PUT', '/enterprise/departments/' + dept.id,
  command({ expectedVersion: dept.version, name: dept.name, parentId: parent?.id ?? null }));
const status = (admin: Enterprise, dept: any, value: string) => admin.post(`/enterprise/departments/${dept.id}/status`, command({ expectedVersion: dept.version, status: value }));
const remove = (admin: Enterprise, dept: any, expected = 200) => admin.api('DELETE', '/enterprise/departments/' + dept.id, command({ expectedVersion: dept.version }), expected);

test('部门编码不可改，状态重复设置不产生额外版本，删除安全重放并保留编码', async ({ admin, deployment }) => {
  const enterpriseRoot = (await admin.get('/enterprise/departments')).items.find((dept: any) => dept.isRoot);
  const a = await admin.department('EMPTY-A'), b = await admin.department('EMPTY-B');
  let leaf = await admin.department('EMPTY-LEAF', { parentId: a.id });
  const before = await admin.get('/enterprise/departments');
  const denied = await admin.api('PUT', '/enterprise/departments/' + leaf.id, command({ expectedVersion: leaf.version, name: leaf.name, code: 'OTHER-CODE' }), 400);
  expect(denied.errorCode).toBe('VALIDATION_ERROR');
  expect(await admin.get('/enterprise/departments')).toEqual(before);
  leaf = await admin.api('PUT', '/enterprise/departments/' + leaf.id, command({ expectedVersion: leaf.version, name: '已编辑' }));
  expect(leaf.code).toBe('EMPTY-LEAF'); expect(leaf.name).toBe('已编辑');
  expect(await admin.get(`/enterprise/departments/${leaf.id}/impact?parentId=${b.id}`)).toMatchObject({ childCount: 0, memberCount: 0, historyCount: 0 });
  leaf = await move(admin, leaf, b);
  expect(leaf.parentId).toBe(b.id);
  expect(await deployment.sql(`select ancestors from sys_dept where dept_id=${leaf.id}`)).toBe(`0,${enterpriseRoot.id},${b.id}`);
  leaf = await status(admin, leaf, 'DISABLED');
  const snapshot = await deployment.sql('select organization_version from enterprise_instance where id=1; select count(*) from enterprise_audit;');
  const repeated = await status(admin, leaf, 'DISABLED');
  expect(repeated.version).toBe(leaf.version);
  expect(await deployment.sql('select organization_version from enterprise_instance where id=1; select count(*) from enterprise_audit;')).toBe(snapshot);
  leaf = await status(admin, leaf, 'ACTIVE'); expect(leaf.status).toBe('ACTIVE');
  const payload = command({ expectedVersion: leaf.version });
  const result = await admin.api('DELETE', '/enterprise/departments/' + leaf.id, payload);
  expect(result.deleted).toBe(true);
  expect(await admin.api('DELETE', '/enterprise/departments/' + leaf.id, payload)).toEqual(result);
  expect(await deployment.sql(`select del_flag from sys_dept where dept_id=${leaf.id}`)).toBe('1');
  expect((await admin.get('/enterprise/departments')).items.some((dept: any) => dept.id === leaf.id)).toBe(false);
  const reused = await admin.post('/enterprise/departments', command({ code: leaf.code, name: '禁止复用' }), 409);
  expect(reused.errorCode).toBe('DUPLICATE_DEPARTMENT_CODE');
  await remove(admin, await current(admin, a.id)); await remove(admin, await current(admin, b.id));
  expect(await deployment.sql("select count(*) from sys_dept where del_flag='1'")).toBe('3');
});

test('子部门、成员和停用祖级阻止删除、创建、移动及新成员分配', async ({ admin, deployment }) => {
  let root = await admin.department('DISABLED-ROOT');
  let branch = await admin.department('DISABLED-BRANCH', { parentId: root.id });
  const outside = await admin.department('OUTSIDE');
  const leaf = await admin.department('OUTSIDE-LEAF', { parentId: outside.id });
  const member = await admin.person('existing.member', branch.id);
  const transfer = await admin.person('transfer.member', outside.id);
  await remove(admin, root, 409); await remove(admin, branch, 409);
  const authBefore = await deployment.sql(`select auth_version from sys_user where user_id=${member.id}`);
  root = await status(admin, root, 'DISABLED');
  const edited = await admin.api('PUT', '/enterprise/people/' + member.id, command({ expectedVersion: member.version, name: '已有人员可编辑', departmentId: branch.id }));
  expect(edited.departmentId).toBe(branch.id);
  const before = await admin.get('/enterprise/departments');
  const targets = [
    ['POST', '/enterprise/people', { login: 'blocked.member', name: '禁止分配', departmentId: branch.id }],
    ['POST', '/enterprise/departments', { code: 'BLOCKED', name: '禁止新增', parentId: branch.id }],
    ['PUT', '/enterprise/departments/' + leaf.id, { expectedVersion: leaf.version, name: leaf.name, parentId: branch.id }],
    ['PUT', '/enterprise/people/' + transfer.id, { expectedVersion: transfer.version, name: transfer.name, departmentId: branch.id }]
  ] as const;
  for (const [method, path, fields] of targets) {
    const denied = await admin.api(method, path, command(fields), 400);
    expect(denied.errorCode).toBe('VALIDATION_ERROR');
  }
  expect(await admin.get('/enterprise/departments')).toEqual(before);
  expect((await admin.get('/enterprise/people/' + transfer.id)).departmentId).toBe(outside.id);
  expect((await admin.get('/enterprise/people?login=blocked.member')).total).toBe(0);
  branch = await status(admin, branch, 'DISABLED');
  await admin.post(`/enterprise/departments/${branch.id}/status`, command({ expectedVersion: branch.version, status: 'ACTIVE' }), 400);
  root = await status(admin, root, 'ACTIVE'); branch = await status(admin, branch, 'ACTIVE');
  expect(root.status).toBe('ACTIVE'); expect(branch.status).toBe('ACTIVE');
  expect((await admin.get('/enterprise/people/' + member.id)).state).toBe(member.state);
  expect(await deployment.sql(`select auth_version from sys_user where user_id=${member.id}`)).toBe(authBefore);
});

test('人员旧主部门、旧祖级与已移除管理范围仍阻止历史部门删除', async ({ admin, deployment }) => {
  const ancestor = await admin.department('HISTORY-ANCESTOR');
  const child = await admin.department('HISTORY-CHILD', { parentId: ancestor.id });
  const destination = await admin.department('HISTORY-DEST'), scope = await admin.department('HISTORY-SCOPE');
  let person = await admin.person('history.member', child.id);
  await admin.activate(person);
  person = await admin.get('/enterprise/people/' + person.id);
  const historyBefore = await deployment.sql(`select id,before_value,after_value from enterprise_audit where object_type='PERSON' and object_id='${person.id}' order by id`);
  await admin.api('PUT', '/enterprise/people/' + person.id, command({ expectedVersion: person.version, name: person.name, departmentId: destination.id }));
  await move(admin, await current(admin, child.id), destination);
  for (const dept of [ancestor, child]) {
    const impact = await admin.get(`/enterprise/departments/${dept.id}/impact`);
    expect(impact.childCount).toBe(0); expect(impact.memberCount).toBe(0); expect(impact.historyCount).toBeGreaterThan(0);
    expect((await remove(admin, await current(admin, dept.id), 409)).errorCode).toBe('DEPARTMENT_HAS_HISTORY');
  }
  person = await admin.get('/enterprise/people/' + person.id);
  await admin.api('PUT', `/enterprise/people/${person.id}/role`, command({ expectedVersion: person.version, role: 'DEPARTMENT_ADMIN', managementScopes: [{ departmentId: scope.id, includeChildren: false }] }));
  expect(await deployment.sql(`select count(*) from enterprise_management_scope where dept_id=${scope.id}`)).toBe('1');
  await remove(admin, scope, 409);
  person = await admin.get('/enterprise/people/' + person.id);
  await admin.api('PUT', `/enterprise/people/${person.id}/role`, command({ expectedVersion: person.version, role: 'EMPLOYEE', managementScopes: [] }));
  expect(await deployment.sql(`select count(*) from enterprise_management_scope where dept_id=${scope.id}`)).toBe('0');
  expect((await admin.get(`/enterprise/departments/${scope.id}/impact`)).historyCount).toBeGreaterThan(0);
  expect((await remove(admin, scope, 409)).errorCode).toBe('DEPARTMENT_HAS_HISTORY');
  const historyAfter = await deployment.sql(`select id,before_value,after_value from enterprise_audit where object_type='PERSON' and object_id='${person.id}' order by id`);
  for (const row of historyBefore.split('\n')) expect(historyAfter.includes(row)).toBe(true);
});

test('移动子树只撤销范围发生变化的会话，保留显式授权和人员历史', async ({ admin, deployment }) => {
  const home = await admin.department('HOME'), common = await admin.department('COMMON');
  const a = await admin.department('SCOPE-A', { parentId: common.id }), b = await admin.department('SCOPE-B', { parentId: common.id });
  let moving = await admin.department('MOVING', { parentId: a.id });
  const descendant = await admin.department('DESCENDANT', { parentId: moving.id });
  const member = await admin.person('tree.member', descendant.id);
  const managers: { person: Record<string, any>; session: Enterprise }[] = [];
  for (const [login, department, includeChildren] of [['scope.old', a, true], ['scope.next', b, true], ['scope.explicit', moving, false], ['scope.common', common, true]] as const) {
    let person = await admin.person(login, home.id);
    await admin.activate(person);
    person = await admin.get('/enterprise/people/' + person.id);
    await admin.api('PUT', `/enterprise/people/${person.id}/role`, command({ expectedVersion: person.version, role: 'DEPARTMENT_ADMIN', managementScopes: [{ departmentId: department.id, includeChildren }] }));
    managers.push({ person, session: await admin.login(login) });
  }
  const authVersions = () => Promise.all(managers.map(manager => deployment.sql(`select auth_version from sys_user where user_id=${manager.person.id}`)));
  const before = await authVersions();
  const grants = await deployment.sql('select user_id,dept_id,include_children from enterprise_management_scope order by user_id,dept_id');
  const history = await deployment.sql(`select id,before_value,after_value from enterprise_audit where object_type='PERSON' and object_id='${member.id}' order by id`);
  const memberBefore = await admin.get('/enterprise/people/' + member.id);
  expect((await managers[0].session.get('/enterprise/people/' + member.id)).id).toBe(member.id);
  await managers[1].session.get('/enterprise/people/' + member.id, 404);
  await managers[2].session.get('/enterprise/people/' + member.id, 404);
  expect((await managers[2].session.get('/enterprise/departments')).items.map((dept: any) => dept.id)).toEqual([moving.id]);
  expect(await admin.get(`/enterprise/departments/${moving.id}/impact?parentId=${b.id}`)).toMatchObject({ childCount: 1, memberCount: 1 });
  await admin.api('PUT', '/enterprise/departments/' + moving.id, command({ expectedVersion: moving.version, name: moving.name, parentId: descendant.id }), 400);
  moving = await move(admin, moving, b);
  expect(moving.parentId).toBe(b.id);
  expect((await current(admin, descendant.id)).version).toBe(descendant.version + 1);
  const after = await authVersions();
  expect(after.map(Number)).toEqual([Number(before[0]) + 1, Number(before[1]) + 1, Number(before[2]), Number(before[3])]);
  await managers[0].session.get('/enterprise/auth/me', 401); await managers[1].session.get('/enterprise/auth/me', 401);
  await managers[2].session.get('/enterprise/auth/me'); await managers[3].session.get('/enterprise/auth/me');
  await (await admin.login('scope.old')).get('/enterprise/people/' + member.id, 404);
  expect((await (await admin.login('scope.next')).get('/enterprise/people/' + member.id)).id).toBe(member.id);
  expect(await deployment.sql('select user_id,dept_id,include_children from enterprise_management_scope order by user_id,dept_id')).toBe(grants);
  expect(await deployment.sql(`select id,before_value,after_value from enterprise_audit where object_type='PERSON' and object_id='${member.id}' order by id`)).toBe(history);
  expect(await admin.get('/enterprise/people/' + member.id)).toEqual(memberBefore);
});
