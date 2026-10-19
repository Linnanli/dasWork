import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, password, type Deployment } from './enterprise.js';

type ConsoleResult = {
  exitCode: number;
  prompts: boolean;
  noListener: boolean;
  leaked: boolean;
  fields: Record<string, string>;
  records: number;
  errorCode: string | null;
};

export async function secretMaintenance(
  deployment: Deployment,
  action: string,
  options: Record<string, string> = {},
  material: string[] = [],
  errorCode?: string
) {
  const name = deployment.project + '-secrets-' + randomUUID().slice(0, 8);
  const cliEnv = {
    SPRING_PROFILES_ACTIVE: 'management,enterprise',
    POSTGRES_HOST: 'postgres',
    POSTGRES_PORT: '5432',
    POSTGRES_DB: 'enterprise_test',
    POSTGRES_USER: 'enterprise_test',
    POSTGRES_PASSWORD: deployment.env.TEST_SERVICE_PASSWORD,
    REDIS_HOST: 'redis',
    REDIS_PORT: '6379',
    REDIS_PASSWORD: deployment.env.TEST_SERVICE_PASSWORD,
    ENTERPRISE_COMMAND_KEY_ID: deployment.env.TEST_COMMAND_KEY_ID,
    ENTERPRISE_COMMAND_KEYS: deployment.env.TEST_COMMAND_KEYS,
    MANAGEMENT_JWT_SECRET: deployment.env.TEST_JWT_SECRET,
    ENTERPRISE_DELIVERY_REDIS_HOST: 'delivery-redis',
    ENTERPRISE_DELIVERY_REDIS_PORT: '6379',
    ENTERPRISE_DELIVERY_REDIS_PASSWORD: deployment.env.TEST_SERVICE_PASSWORD,
    ENTERPRISE_DELIVERY_KEY: deployment.env.TEST_DELIVERY_KEY,
    ENTERPRISE_AI_SECRET_ROOT: '/var/lib/daswork/provider-secrets/store',
    ENTERPRISE_AI_SECRET_ENCRYPTION_KEY_ID: 'test-secret-encryption-v1',
    ENTERPRISE_AI_SECRET_ENCRYPTION_KEYS: deployment.env.TEST_SECRET_ENCRYPTION_KEYS,
    ENTERPRISE_AI_SECRET_FINGERPRINT_KEY_ID: deployment.env.TEST_SECRET_FINGERPRINT_KEY_ID,
    ENTERPRISE_AI_SECRET_FINGERPRINT_KEYS: deployment.env.TEST_SECRET_FINGERPRINT_KEYS,
    ENTERPRISE_IMPORT_VALIDATED: 'false',
    ENTERPRISE_TRUSTED_PROXY_HOSTS: ''
  };
  const image = await deployment.compose(['images', '-q', 'backend']);
  const jar = fileURLToPath(new URL('../../../backend/ruoyi-admin/target/ruoyi-admin.jar', import.meta.url));
  const args = [
    'docker',
    'run',
    '--rm',
    '--interactive',
    '--tty',
    '--log-driver',
    'none',
    '--user',
    '0:0',
    '--name',
    name,
    '--label',
    'com.daswork.test-run=' + process.env.MANAGEMENT_TEST_RUN_ID,
    '--label',
    'com.daswork.test-client=true',
    '--label',
    'com.docker.compose.project=' + deployment.project,
    '--network',
    deployment.project + '_default',
    '--read-only',
    '--memory',
    '768m',
    '--tmpfs',
    '/tmp:rw,noexec,nosuid,size=64m',
    '--tmpfs',
    '/app/logs:rw,noexec,nosuid,size=32m',
    '--mount',
    'type=bind,src=' + jar + ',dst=/app/final.jar,readonly',
    '--mount',
    'type=volume,src=' + deployment.project + '_test-provider-secrets,dst=/var/lib/daswork/provider-secrets',
    '--entrypoint',
    'java'
  ];
  for (const key of Object.keys(cliEnv)) args.push('--env', key);
  args.push(
    image,
    '-Xms64m',
    '-Xmx512m',
    '-Dloader.main=org.dromara.web.enterprise.EnterpriseSecretCli',
    '-cp',
    '/app/final.jar',
    'org.springframework.boot.loader.launch.PropertiesLauncher',
    action,
    ...Object.entries(options).flatMap(([key, value]) => [key, value])
  );
  const result = await new Promise<ConsoleResult>((resolve, reject) => {
    const child = spawn('python3', [fileURLToPath(new URL('./secret-console.py', import.meta.url))], {
      env: { ...deployment.env, ...cliEnv },
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let output = '';
    child.stdout.on('data', chunk => {
      output += chunk.toString();
    });
    child.stderr.resume();
    child.on('error', () => reject(new Error('Python 3 with PTY support is required')));
    child.on('close', code => {
      if (code !== 0) reject(new Error('Isolated secret maintenance console failed'));
      else {
        try {
          resolve(JSON.parse(output));
        } catch {
          reject(new Error('Invalid safe console response'));
        }
      }
      output = '';
    });
    child.stdin.end(
      JSON.stringify({
        command: args,
        name,
        reason: '隔离凭据卷维护验证',
        confirmation: options['--maintenance'] ?? options['--reconciliation'],
        secrets: [
          password,
          ...material,
          ...Object.values(cliEnv).filter(
            value =>
              value === deployment.env.TEST_SERVICE_PASSWORD ||
              value === deployment.env.TEST_JWT_SECRET ||
              value === deployment.env.TEST_DELIVERY_KEY ||
              value === deployment.env.TEST_COMMAND_KEYS ||
              value === deployment.env.TEST_SECRET_ENCRYPTION_KEYS ||
              value === deployment.env.TEST_SECRET_FINGERPRINT_KEYS
          ),
          deployment.env.TEST_COMMAND_KEY,
          deployment.env.TEST_SECRET_ENCRYPTION_KEY,
          deployment.env.TEST_SECRET_FINGERPRINT_KEY
        ]
      })
    );
  });
  expect(result.exitCode).toBe(errorCode ? 1 : 0);
  expect(result.leaked).toBe(false);
  expect(result.errorCode).toBe(errorCode ?? null);
  if (!['secrets-status', 'secrets-inventory', 'secrets-backup-info'].includes(action)) {
    expect(result.prompts).toBe(true);
    expect(result.noListener).toBe(true);
  }
  return result;
}
