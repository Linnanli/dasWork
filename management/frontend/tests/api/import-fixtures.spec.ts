import { test, expect } from '../fixtures/enterprise.js';

test('产品原始 XLSX 部门和人员输入保留层级及文本编号', async ({ admin }) => {
  const departments = await admin.previewFile('departments-valid.xlsx', 'DEPARTMENTS');
  expect(departments.counts.errors).toBe(0);
  expect((await admin.commit(departments)).counts.added).toBe(2);
  expect((await admin.get('/enterprise/departments')).items.find((dept: any) => dept.code === 'DA1').parentCode).toBe('DA');
  const batch = await admin.previewFile('people-valid.xlsx');
  expect(batch.counts.errors).toBe(0);
  const result = await admin.commit(batch);
  expect(result.counts.added).toBe(1);
  expect((await admin.get('/enterprise/people?login=0001')).items[0]).toMatchObject({ login: '0001', jobNumber: '00123' });
  expect(await admin.commit(batch)).toEqual(result);
});

for (const fixture of [
  { file: 'people-duplicate.xlsx', kind: 'PEOPLE', error: 'DUPLICATE_LOGIN', saved: 1 },
  { file: 'people-missing-department.xlsx', kind: 'PEOPLE', error: 'UNKNOWN_DEPARTMENT', saved: 0 },
  { file: 'departments-cycle.xlsx', kind: 'DEPARTMENTS', error: 'DEPARTMENT_CYCLE', saved: 0 }
]) {
  test(`产品 XLSX ${fixture.file} 返回行错误并只保存有效行`, async ({ admin, deployment }) => {
    if (fixture.kind === 'PEOPLE') await admin.department('DA');
    const batch = await admin.previewFile(fixture.file, fixture.kind);
    expect(batch.state).toBe('INVALID');
    expect(batch.rows.some((row: any) => row.errors.some((error: any) => error.code === fixture.error))).toBe(true);
    const report = await fetch(deployment.baseURL + `/api/enterprise/imports/${batch.batchId}/errors`, {
      headers: { Authorization: 'Bearer ' + admin.token }
    });
    expect(report.status).toBe(200);
    const csv = await report.text();
    expect(csv).toContain(fixture.error);
    expect(/password|credential|resetCode/i.test(csv.split(/\r?\n/)[0])).toBe(false);
    const before = await deployment.sql('select count(*) from sys_user');
    const result = await admin.commit(batch);
    expect(result.counts.added + result.counts.updated).toBe(fixture.saved);
    expect(result.rows.filter((row: any) => row.state === 'FAILED')).toHaveLength(batch.rows.length - fixture.saved);
    expect(Number(await deployment.sql('select count(*) from sys_user')) - Number(before)).toBe(fixture.saved);
  });
}
