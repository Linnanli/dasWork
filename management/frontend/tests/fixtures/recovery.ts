import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, password, type Deployment } from './enterprise.js';

export async function recover(deployment: Deployment, account: string, reason: string, confirmation = account, errorCode?: string) {
  const name = deployment.project + '-recovery-' + randomUUID().slice(0, 8);
  const cliEnv = { SPRING_PROFILES_ACTIVE: 'management,enterprise', POSTGRES_HOST: 'postgres', POSTGRES_PORT: '5432',
    POSTGRES_DB: 'enterprise_test', POSTGRES_USER: 'enterprise_test', POSTGRES_PASSWORD: deployment.env.TEST_SERVICE_PASSWORD,
    REDIS_HOST: 'redis', REDIS_PORT: '6379', REDIS_PASSWORD: deployment.env.TEST_SERVICE_PASSWORD,
    ENTERPRISE_COMMAND_KEY_ID: deployment.env.TEST_COMMAND_KEY_ID, ENTERPRISE_COMMAND_KEYS: deployment.env.TEST_COMMAND_KEYS,
    MANAGEMENT_JWT_SECRET: deployment.env.TEST_JWT_SECRET, ENTERPRISE_DELIVERY_REDIS_HOST: 'delivery-redis', ENTERPRISE_DELIVERY_REDIS_PORT: '6379',
    ENTERPRISE_DELIVERY_REDIS_PASSWORD: deployment.env.TEST_SERVICE_PASSWORD, ENTERPRISE_DELIVERY_KEY: deployment.env.TEST_DELIVERY_KEY,
    ENTERPRISE_IMPORT_VALIDATED: 'false', ENTERPRISE_TRUSTED_PROXY_HOSTS: '' };
  const env = { ...deployment.env, ...cliEnv };
  const image = await deployment.compose(['images', '-q', 'backend']);
  const jar = fileURLToPath(new URL('../../../backend/ruoyi-admin/target/ruoyi-admin.jar', import.meta.url));
  const args = ['docker', 'run', '--rm', '--interactive', '--tty', '--log-driver', 'none', '--user', '0:0', '--name', name,
    '--label', 'com.daswork.test-run=' + process.env.MANAGEMENT_TEST_RUN_ID, '--label', 'com.daswork.test-client=true',
    '--label', 'com.docker.compose.project=' + deployment.project, '--network', deployment.project + '_enterprise-data',
    '--read-only', '--memory', '768m', '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m', '--tmpfs', '/app/logs:rw,noexec,nosuid,size=32m',
    '--mount', 'type=bind,src=' + jar + ',dst=/app/final.jar,readonly', '--entrypoint', 'java'];
  for (const key of Object.keys(cliEnv)) args.push('--env', key);
  args.push(image, '-Xms64m', '-Xmx512m', '-Dloader.main=org.dromara.web.enterprise.EnterpriseRecoveryCli', '-cp', '/app/final.jar',
    'org.springframework.boot.loader.launch.PropertiesLauncher', '--account', account);
  const result = await new Promise<Record<string, any>>((resolve, reject) => {
    const child = spawn('python3', [fileURLToPath(new URL('./console.py', import.meta.url))], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk.toString(); });
    child.stderr.resume();
    child.on('error', () => reject(new Error('Python 3 with PTY support is required for recovery tests')));
    child.on('close', code => {
      if (code !== 0) reject(new Error('Isolated recovery console failed'));
      else { try { resolve(JSON.parse(output)); } catch { reject(new Error('Invalid recovery fixture response')); } }
      output = '';
    });
    child.stdin.end(JSON.stringify({ command: args, name, reason, confirmation,
      secrets: [password, deployment.env.TEST_SERVICE_PASSWORD, deployment.env.TEST_JWT_SECRET, deployment.env.TEST_DELIVERY_KEY,
        deployment.env.TEST_COMMAND_KEY, deployment.env.TEST_COMMAND_KEYS] }));
  });
  expect(result.exitCode).toBe(errorCode ? 1 : 0);
  expect(result.prompts).toBe(true); expect(result.noListener).toBe(true); expect(result.leaked).toBe(false);
  expect(result.hasHash).toBe(false);
  expect(result.eventIds).toHaveLength(1);
  expect(result.errorCode).toBe(errorCode ?? null);
  if (!errorCode) expect(typeof result.credential === 'string').toBe(true);
  return result;
}
