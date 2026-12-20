import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

// Load the real React page and API adapter in Chromium with a deterministic in-memory enterprise transport.
test('管理员预览、保存和发布连接器，密钥不会带入发布请求', async ({ page }) => {
  const require = createRequire(import.meta.url);
  const esbuild = require(require.resolve('esbuild', { paths: [resolve('node_modules/.pnpm')] }));
  const result = await esbuild.build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import {createRoot} from 'react-dom/client';
      import {App} from 'antd';
      import Page from './src/pages/admin/mcp';
      createRoot(document.getElementById('root')).render(<App><Page/></App>);
    `
    },
    bundle: true,
    write: false,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    alias: { '@': resolve('src') },
    plugins: [
      {
        name: 'enterprise-test',
        setup(builder: any) {
          builder.onResolve(
            { filter: /^(@\/stores\/enterpriseStore|@\/api\/enterprise|\.\/request|\.\.\/ai-catalog\/access)$/ },
            ({ path, importer }: { path: string; importer: string }) =>
              importer.includes('/src/') && !importer.includes('node_modules') ? { path, namespace: 'stub' } : undefined
          );
          builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
            contents: `
        export const useEnterpriseStore = fn=>fn({generation:1, identity:{role:'ENTERPRISE_ADMIN',purpose:'NORMAL',state:'ACTIVE'}});
        export const denied = ()=>false;
        export const listPeople = async()=>({items:[]});
        export const listDepartments = async()=>({items:[]});
        export const enterpriseRequest = async request=>window.dispatchRequest(request);
      `
          }));
        }
      }
    ]
  });
  const requests: Array<{
    url: string;
    method: string;
    headers: Record<string, string>;
    data: Record<string, unknown>;
  }> = [];
  let rows: unknown[] = [];
  let failPublish = true;
  let failPreview = true;
  await page.exposeFunction('dispatchRequest', (req: (typeof requests)[number]) => {
    requests.push(req);
    if (req.method === 'GET') return rows;
    if (req.url.endsWith('/preview')) {
      if (failPreview) {
        failPreview = false;
        throw new Error('网关未能预览工具');
      }
      return ['whoami'];
    }
    const publication = {
      serverId: 'da5eb048-4eed-465c-9dff-36cd82fb527c',
      alias: 'sample',
      name: '示例',
      oauth: true,
      syncPending: failPublish && req.url.endsWith('/publish'),
      scope: req.url.endsWith('/publish')
        ? req.data
        : { enabled: false, enterpriseWide: false, departments: [], employees: [], bindings: [] }
    };
    rows = [{ publication, config: { transport: 'http', auth: 'oauth2', url: 'https://example.test/mcp' } }];
    if (publication.syncPending) {
      failPublish = false;
      throw new Error('权限同步未完成');
    }
    return publication;
  });
  await page.setContent('<main id="root"></main>');
  await page.addScriptTag({ content: result.outputFiles[0].text });
  await page.getByRole('button', { name: '新增连接器' }).click();
  const panel = page.getByRole('dialog');
  await panel.getByLabel('名称', { exact: true }).fill('示例');
  await panel.getByLabel('别名', { exact: true }).fill('not-allowed');
  await expect(panel.getByText(/使用小写字母开头/)).toBeVisible();
  await panel.getByLabel('别名', { exact: true }).fill('sample');
  await panel.getByLabel('MCP 服务地址').fill('https://example.test/mcp');
  await panel.getByLabel('Client Secret').fill('sample-value');
  await panel.getByRole('button', { name: '预览工具' }).click();
  await expect(page.getByText(/网关未能预览工具/).first()).toBeVisible();
  await expect(page.getByText('已读取 0 个工具')).toHaveCount(0);
  await panel.getByRole('button', { name: '预览工具' }).click();
  await expect(page.getByText('已读取 1 个工具')).toBeVisible();
  await panel.getByRole('button', { name: /保\s*存/ }).click();
  await expect(page.getByText('未发布', { exact: true })).toBeVisible();
  await page
    .getByRole('button', { name: /发\s*布/ })
    .first()
    .click();
  await panel.getByRole('switch').click();
  await panel.getByRole('button', { name: '确认发布' }).click();
  await expect(page.getByText('权限待同步', { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: /close/i }).click();
  await page.getByRole('button', { name: '重试同步' }).click();
  await expect(page.getByText('已启用', { exact: true })).toBeVisible();
  expect(requests.every(r => r.headers['X-Daswork-AI-Contract'] === 'LITELLM_NATIVE_V1')).toBeTruthy();
  expect(requests.filter(r => r.url.endsWith('/publish'))).toHaveLength(2);
  expect(requests.filter(r => r.url.endsWith('/publish')).at(-1)?.data).toEqual({
    enabled: true,
    enterpriseWide: true,
    departments: [],
    employees: [],
    bindings: []
  });
  rows = [{ ...(rows[0] as object), config: null }];
  await page.getByRole('button', { name: /刷\s*新/ }).click();
  await expect(page.getByText('网关配置缺失')).toBeVisible();
  await expect(page.getByRole('button', { name: '调整范围' })).toBeDisabled();
});
