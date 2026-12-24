import { test, expect, command, password, Enterprise } from '../fixtures/enterprise.js';

test('企业会话保留系统管理、系统监控和固定角色，移除模板菜单及其接口', async ({ admin }) => {
  const navigation = await admin.get('/enterprise/navigation');
  const titles = (routes: any[]): string[] => routes.flatMap(route => [route.meta?.title, ...titles(route.children ?? [])]);
  const visible = titles(navigation.routes);
  expect(visible).toEqual(expect.arrayContaining(['系统管理', '用户管理', '系统监控', '在线用户', '缓存监控', 'Admin监控']));
  const menus = await admin.get('/system/menu/list');
  const configured = (Array.isArray(menus) ? menus : menus.rows).map((menu: any) => menu.menuName);
  for (const name of ['PLUS官网', 'AI会话', '测试菜单', '测试单表', '测试树表', '系统工具', '代码生成', '修改生成配置', '任务调度中心', 'AI控制台']) {
    expect(visible).not.toContain(name);
    expect(configured).not.toContain(name);
  }
  expect(navigation.userInfo.permissions).toEqual(['*:*:*']);
  expect(navigation.modules).toEqual({ workflow: false, admin: false });
  expect((await admin.get('/enterprise/roles')).items).toHaveLength(3);
  for (const path of ['/system/dict/type/list', '/system/config/list', '/system/post/list',
    '/system/notice/list', '/system/client/list', '/monitor/operlog/list', '/monitor/loginInfo/list',
    '/monitor/online/list', '/monitor/cache', '/resource/oss/config/list', '/resource/message/box']) {
    await test.step(path, async () => { await admin.get(path); });
  }
  for (const path of ['/tool/gen/list', '/demo/demo/list', '/demo/tree/list']) {
    expect((await admin.get(path, 404)).errorCode).toBe('TEMPLATE_API_DISABLED');
  }
  expect((await admin.post('/snail-ai/user/register', {}, 404)).errorCode).toBe('TEMPLATE_API_DISABLED');
});

test('原人员表单字段、岗位、筛选、版本与 XLSX 导出兼容', async ({ admin }) => {
  const dept = await admin.department('QA-A', { orderNum: 5, deptCategory: '研发', phone: '13800000001', email: 'a@example.com' });
  const other = await admin.department('QA-B');
  expect(dept).toMatchObject({ orderNum: 5, deptCategory: '研发', phone: '13800000001', email: 'a@example.com' });
  await admin.post('/system/post', { deptId: dept.id, postCode: 'QA-P', postName: '研发岗位', postCategory: '研发', postSort: 1, status: '0' });
  const posts = (await admin.get('/enterprise/post-options?departmentId=' + dept.id)).items;
  expect(posts[0].postName).toBe('研发岗位');
  let person = await admin.person('parity.worker', dept.id, { name: '完整资料员工', jobNumber: '00001', phoneNumber: '13900000001', gender: '1', email: 'person@example.com', remark: '原模板资料', postIds: [posts[0].postId] });
  expect(person).toMatchObject({ phoneNumber: '13900000001', gender: '1', remark: '原模板资料', postIds: [posts[0].postId] });
  await admin.activate(person);
  const before = await admin.get('/enterprise/people/' + person.id);
  person = await admin.api('PUT', '/enterprise/people/' + person.id, command({ expectedVersion: before.version, name: '资料修改', departmentId: dept.id, phoneNumber: '13900000002', email: '', gender: '0', remark: '', postIds: [] }));
  expect(person).toMatchObject({ email: '', remark: null, postIds: [], phoneNumber: '13900000002' });
  await admin.api('PUT', '/enterprise/people/' + person.id, command({ expectedVersion: before.version, name: '覆盖', departmentId: dept.id }), 409);
  const filtered = await admin.get('/enterprise/people?phoneNumber=13900000002&name=' + encodeURIComponent('资料') + '&state=ENABLED');
  expect(filtered.total).toBe(1); expect(filtered.items[0].id).toBe(person.id);
  const book = await admin.workbook('/enterprise/people/export?phoneNumber=13900000002');
  expect(book.worksheets[0].rowCount).toBe(2);
  expect(book.worksheets[0].getCell('B2').value).toBe('parity.worker');
  expect(book.worksheets[0].getCell('E2').value).toBe('00001');
  await admin.person('bad.post.user', other.id).then(async invalid => {
    const result = await admin.api('PUT', '/enterprise/people/' + invalid.id, command({ expectedVersion: invalid.version, name: invalid.name, departmentId: other.id, postIds: [posts[0].postId] }), 400);
    expect(result.errorCode).toBe('VALIDATION_ERROR');
    expect((await admin.get('/enterprise/people/' + invalid.id)).postIds).toEqual([]);
  });
  await admin.post('/enterprise/people', command({ login: 'bad.post.create', name: '无效岗位', departmentId: other.id, postIds: [posts[0].postId] }), 400);
  expect((await admin.get('/enterprise/people?login=bad.post.create')).total).toBe(0);
});

test('部分导入按行保存，原命令和新命令重试均不重复创建', async ({ admin, deployment }) => {
  await admin.department('QA-A');
  const batch = await admin.preview([
    ['row.first', '导入成功1', 'QA-A', '00123', 'one@example.com', '13800000003', '0', '导入备注'],
    ['row.missing', '错误部门', 'UNKNOWN'], ['row.second', '导入成功2', 'QA-A', '00124'],
    ['ROW.FIRST', '重复账号', 'QA-A']
  ]);
  const payload = command({ expectedVersion: batch.version });
  const path = `/enterprise/imports/${batch.batchId}/commit`;
  const [result, concurrent] = await Promise.all([admin.post(path, payload), admin.post(path, payload)]);
  expect(result).toEqual(concurrent);
  expect(result.counts).toEqual({ added: 2, updated: 0, moved: 0, errors: 2 });
  expect(result.rows.map((row: any) => row.state)).toEqual(['SAVED', 'FAILED', 'SAVED', 'FAILED']);
  expect((await admin.get('/enterprise/people?login=row.first')).items[0]).toMatchObject({ jobNumber: '00123', phoneNumber: '13800000003' });
  expect(await admin.post(path, payload)).toEqual(result);
  expect(await admin.commit(batch)).toEqual(result);
  expect((await admin.get(`/enterprise/imports/${batch.batchId}`)).result).toEqual(result);
  expect((await admin.get('/enterprise/commands/' + payload.commandId)).result).toEqual(result);
  expect(await deployment.sql('select count(*) from enterprise_delivery')).toBe('2');
  const other = await admin.preview([['row.command.reuse', '不应创建', 'QA-A']]);
  const denied = await admin.post(`/enterprise/imports/${other.batchId}/commit`, { ...payload, expectedVersion: other.version }, 409);
  expect(denied.errorCode).toBe('COMMAND_CONFLICT');
  expect((await admin.get('/enterprise/people?login=row.command.reuse')).total).toBe(0);
  expect(await deployment.sql(`select count(*) from enterprise_import_row where batch_id='${other.batchId}'`)).toBe('0');
});

test('UPSERT 中过期行失败，其余行仍保存', async ({ admin }) => {
  const dept = await admin.department('QA-A');
  const first = await admin.person('row.first', dept.id, { jobNumber: '00123' });
  const batch = await admin.preview([['row.first', '过期编辑', 'QA-A'], ['row.third', '新增第三人', 'QA-A']], 'PEOPLE', 'UPSERT');
  await admin.api('PUT', '/enterprise/people/' + first.id, command({ expectedVersion: first.version, name: '已被修改', departmentId: dept.id }));
  const result = await admin.commit(batch);
  expect(result.counts).toMatchObject({ added: 1, errors: 1 });
  expect(result.rows[0].errors[0].code).toBe('VERSION_CONFLICT');
  expect((await admin.get('/enterprise/people/' + first.id)).name).toBe('已被修改');
});

test('审计故障只回滚所在行，后续行与审计正常提交', async ({ admin, deployment }) => {
  await admin.department('QA-A');
  await deployment.sql(`create function test_audit_fault() returns trigger language plpgsql as $$ begin
    if new.action='CREATE_PERSON' and new.after_value->>'login'='row.audit.fail' then raise exception 'test audit failure'; end if;
    return new; end; $$; create trigger test_audit_fault before insert on enterprise_audit for each row execute function test_audit_fault();`);
  try {
    const batch = await admin.preview([['row.audit.fail', '审计故障', 'QA-A'], ['row.audit.ok', '正常保存', 'QA-A']]);
    const result = await admin.commit(batch);
    expect(result.counts).toMatchObject({ added: 1, errors: 1 });
    expect((await admin.get('/enterprise/people?login=row.audit.fail')).total).toBe(0);
    expect((await admin.get('/enterprise/people?login=row.audit.ok')).total).toBe(1);
    expect(await deployment.sql('select count(*) from enterprise_delivery')).toBe('1');
  } finally {
    await deployment.sql('drop trigger test_audit_fault on enterprise_audit; drop function test_audit_fault();');
  }
});

test('停用立即撤销会话，重置凭据只能领取一次，旧解锁旁路关闭', async ({ admin }) => {
  const dept = await admin.department('QA-A');
  let person = await admin.person('parity.worker', dept.id);
  const employee = await admin.activate(person);
  person = await admin.get('/enterprise/people/' + person.id);
  person = await admin.post(`/enterprise/people/${person.id}/status`, command({ expectedVersion: person.version, state: 'DISABLED', confirmationLogin: person.login }));
  await employee.get('/enterprise/auth/me', 401);
  person = await admin.post(`/enterprise/people/${person.id}/status`, command({ expectedVersion: person.version, state: 'ACTIVE', confirmationLogin: person.login }));
  expect(person.state).toBe('ACTIVE');
  const issued = await admin.post(`/enterprise/people/${person.id}/credentials`, command({ expectedVersion: person.version, kind: 'RESET' }));
  const delivered = await admin.post(`/enterprise/deliveries/${issued.deliveryId}/claim`, {});
  await admin.post(`/enterprise/deliveries/${issued.deliveryId}/claim`, {}, 410);
  const result = await admin.post('/enterprise/auth/reset-login', { login: person.login, code: delivered.items[0].credential });
  // The reset token stays in memory; it never enters an assertion diff or artifact.
  const limited = new Enterprise(admin.deployment, result.token);
  await limited.post('/enterprise/auth/change-password', { password, confirmPassword: password, commandId: command().commandId });
  person = await admin.get('/enterprise/people/' + person.id);
  await admin.post(`/enterprise/people/${person.id}/unlock`, command({ expectedVersion: person.version }));
  await admin.get('/system/user/unlock/' + person.id, 404);
});

test('个人资料和自主改密保留原日志，并保护最后管理员', async ({ admin, deployment }) => {
  const root = (await admin.get('/enterprise/departments')).items.find((dept: any) => dept.isRoot);
  let profile = await admin.get('/enterprise/profile');
  profile = await admin.api('PUT', '/enterprise/profile', command({ expectedVersion: profile.version, name: '资料验收管理员', phoneNumber: '13800000009', email: 'admin@example.com', gender: '2' }));
  expect(profile).toMatchObject({ name: '资料验收管理员', phoneNumber: '13800000009', departmentId: root.id });
  const nextPassword = '个人 密码 9Q!mZn7#rT4-Star';
  await admin.post('/enterprise/auth/own-password', { oldPassword: password, password: nextPassword, expectedVersion: profile.version, commandId: command().commandId });
  await admin.get('/enterprise/profile', 401);
  const current = await admin.login('test.admin', nextPassword);
  profile = await current.get('/enterprise/profile');
  const denied = await current.api('DELETE', '/enterprise/people/' + profile.id, command({ expectedVersion: profile.version, confirmationLogin: profile.login }), 409);
  expect(denied.errorCode).toBe('LAST_ADMIN_PROTECTED');
  expect((await current.get('/monitor/operlog/list?pageNum=1&pageSize=100&title=' + encodeURIComponent('企业管理'))).rows.length).toBeGreaterThan(0);
  const serialized = await deployment.sql("select coalesce(string_agg(result::text,''),'') from enterprise_command")
    + await deployment.sql("select coalesce(string_agg(oper_param || json_result,''),'') from sys_oper_log");
  expect(serialized.includes(password) || serialized.includes(nextPassword)).toBe(false);
  await current.post('/enterprise/auth/logout', {});
  await expect.poll(() => deployment.sql("select count(distinct msg) from sys_login_info where user_name='test.admin' and msg in ('企业登录成功','企业退出成功')")).toBe('2');
});

test('逻辑删除保留账号，批量删除版本冲突时全部保持不变', async ({ admin }) => {
  const dept = await admin.department('QA-A');
  const deleted = await admin.person('deleted.person', dept.id);
  const remove = (person: any) => ({ id: person.id, expectedVersion: person.version, confirmationLogin: person.login });
  await admin.api('DELETE', '/enterprise/people/' + deleted.id, command({ expectedVersion: deleted.version, confirmationLogin: deleted.login }));
  await admin.get('/enterprise/people/' + deleted.id, 404);
  await admin.post('/enterprise/people', command({ login: deleted.login, name: '复用', departmentId: dept.id }), 409);
  const a = await admin.person('bulk.first', dept.id), b = await admin.person('bulk.second', dept.id);
  await admin.post('/enterprise/people/delete', command({ items: [remove(a), { ...remove(b), expectedVersion: b.version + 1 }] }), 409);
  expect((await admin.get('/enterprise/people/' + a.id)).id).toBe(a.id);
  expect((await admin.get('/enterprise/people/' + b.id)).id).toBe(b.id);
  const payload = command({ items: [remove(a), remove(b)] });
  const result = await admin.post('/enterprise/people/delete', payload);
  expect(result.count).toBe(2);
  expect(await admin.post('/enterprise/people/delete', payload)).toEqual(result);
});
