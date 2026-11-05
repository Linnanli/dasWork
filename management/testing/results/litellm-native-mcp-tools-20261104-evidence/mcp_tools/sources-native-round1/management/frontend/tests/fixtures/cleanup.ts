import { Deployment, execute } from './enterprise.js';

/** A second cleanup boundary for interrupted workers; selects only this invocation's labels. */
export default async function cleanup() {
  const runId = process.env.MANAGEMENT_TEST_RUN_ID;
  if (!runId || !/^[a-f0-9]{8}$/.test(runId)) throw new Error('Missing test run identity for cleanup');
  // Parse every required Compose variable even when cleaning resources left by an interrupted worker.
  const env = new Deployment().env;
  const projects = new Set<string>();
  for (const resource of ['container', 'network', 'volume']) {
    const names = await execute([resource === 'container' ? 'ps' : resource, ...(resource === 'container' ? ['-a'] : ['ls']),
      '--filter', 'label=com.daswork.test-run=' + runId, '--format', resource === 'volume' ? '{{.Name}}' : '{{.ID}}'], env);
    for (const name of names.split('\n').filter(Boolean)) {
      const labels = JSON.parse(await execute([resource, 'inspect', '--format', resource === 'container' ? '{{json .Config.Labels}}' : '{{json .Labels}}', name], env));
      if (labels['com.daswork.test-run'] !== runId) throw new Error('Unexpected test resource identity');
      projects.add(labels['com.docker.compose.project']);
      if (resource === 'container' && labels['com.daswork.test-client'] === 'true') {
        await execute(['rm', '--force', name], env);
      }
    }
  }
  for (const project of projects) {
    if (!/^daswork-test-[a-f0-9]{8}$/.test(project)) throw new Error('Unexpected test project identity');
    await execute(['compose', '--env-file', '/dev/null', '--project-name', project, '-f', 'testing/compose.yml', 'down', '--volumes', '--remove-orphans', '--rmi', 'local'], env);
  }
}
