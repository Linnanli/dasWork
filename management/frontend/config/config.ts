import { defineConfig } from '@umijs/max';
import { createUmiAppConfig } from '../vite.config';

const appConfig = createUmiAppConfig();

export default defineConfig({
  title: appConfig.title,
  antd: {},
  access: {},
  model: {},
  initialState: {},
  vite: appConfig.vite,
  npmClient: 'pnpm',
  hash: true,
  esbuildMinifyIIFE: true,
  history: {
    type: 'browser'
  },
  base: appConfig.base,
  publicPath: appConfig.publicPath,
  routes: [
    { path: '/', component: './admin/ModeGate', layout: false, routes: [
    { path: '/admin/setup', component: './admin/setup', layout: false },
    { path: '/admin/login', component: './admin/login', layout: false },
    { path: '/admin/change-password', component: './admin/change-password', layout: false },
    {
      path: '/admin', component: './admin/EnterpriseLayout', layout: false,
      routes: [
        { path: '/admin', redirect: '/system/user' },
        { path: '/admin/home', component: './index' },
        { path: '/admin/models', component: './admin/ai-catalog' },
        { path: '/admin/budgets', component: './admin/budgets' },
        { path: '/admin/native-logs', component: './admin/native-logs' },
        { path: '/admin/mcp', component: './admin/mcp' },
        { path: '/admin/native-subjects', component: './admin/native-subjects' },
        { path: '/admin/task-keys', component: './admin/task-keys' },
        { path: '/admin/traces', component: './admin/task-keys' },
        { path: '/admin/*', component: './error/404' }
      ]
    },
    { path: '/login', component: './login', layout: false },
    { path: '/register', component: './register', layout: false },
    { path: '/social-callback', component: './socialCallback', layout: false },
    { path: '/401', component: './error/401', layout: false },
    { path: '/404', component: './error/404', layout: false },
    { path: '/redirect/*', component: './redirect', layout: false },
    {
      path: '/',
      component: './admin/ManagementLayout',
      routes: [
        { path: '/', redirect: '/index' },
        { path: '/index', component: './index' },
        { path: '/user/profile', component: './system/user/profile' },
        { path: '/system/user/:id', component: './system/user/detail' },
        { path: '*', component: './dynamicPage' }
      ]
    }
    ] }
  ],
  proxy: appConfig.proxy
});
