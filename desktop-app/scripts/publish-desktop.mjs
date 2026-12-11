/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { appendFile, readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  downloadName,
  normalizeEnterpriseSiteUrl,
  verifySiteConnection
} from '../src/main/auth/desktopSiteConnection.mjs'
import { releaseVersionPattern, verifyReleaseAssets } from './release-artifacts.mjs'
import {
  loadAppToolsReleaseGates,
  verifyAppToolsReleaseGates
} from './verify-app-tools-release-gates.mjs'

const candidateNames = [
  'release-desktop-macos-x64',
  'release-desktop-macos-arm64',
  'release-desktop-windows-x64',
  'release-desktop-linux-x64'
]
const buildWorkflow = '.github/workflows/desktop-release.yml'
const branchPattern = /^(?:main|release\/[^/\s]{1,100})$/u
const env = process.env

function runId(value, label) {
  const id = Number(value)
  if (!/^[1-9]\d*$/u.test(value ?? '') || !Number.isSafeInteger(id)) {
    throw new Error(label + ' must be a GitHub Actions run ID')
  }
  return id
}

async function github(path) {
  const response = await fetch(
    env.GITHUB_API_URL + '/repos/' + env.GITHUB_REPOSITORY + '/actions/' + path,
    {
      headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + env.GH_TOKEN }
    }
  )
  if (!response.ok)
    throw new Error('GitHub Actions API returned HTTP ' + response.status + ' for ' + path)
  return response.json()
}

async function trustedRun(id) {
  const run = await github('runs/' + id)
  if (
    run.status !== 'completed' ||
    run.conclusion !== 'success' ||
    !['push', 'workflow_dispatch'].includes(run.event) ||
    run.head_repository?.full_name?.toLowerCase() !== env.GITHUB_REPOSITORY.toLowerCase() ||
    !branchPattern.test(run.head_branch ?? '') ||
    !/^[a-f0-9]{40}$/u.test(run.head_sha ?? '')
  ) {
    throw new Error(
      'Run ' +
        id +
        ' must be a successful build or evidence run from main or release/* in this repository'
    )
  }
  return run
}

async function artifactIds(id, names) {
  const { artifacts } = await github('runs/' + id + '/artifacts?per_page=100')
  return names.map((name) => {
    const matches = artifacts.filter((item) => item.name === name && !item.expired)
    if (matches.length !== 1)
      throw new Error('Run ' + id + ' is missing an unexpired ' + name + ' artifact')
    return matches[0].id
  })
}

async function output(key, value) {
  await appendFile(env.GITHUB_OUTPUT, key + '=' + value + '\n')
}

async function resolveRuns() {
  const build = runId(env.BUILD_RUN_ID, 'build_run_id')
  const evidence = runId(env.EVIDENCE_RUN_ID, 'evidence_run_id')
  const [run] = await Promise.all([trustedRun(build), trustedRun(evidence)])
  if (run.path !== buildWorkflow || run.event !== 'workflow_dispatch') {
    throw new Error('Select a manually triggered publishable Desktop internal build')
  }
  const publicKey = env.DASWORK_DESKTOP_SITE_PUBLIC_KEY
  if (!publicKey) throw new Error('Configure DASWORK_DESKTOP_SITE_PUBLIC_KEY')
  const fingerprint = createHash('sha256').update(publicKey).digest('hex')
  const [installers, evidenceIds] = await Promise.all([
    artifactIds(
      build,
      candidateNames.map((name) => name + '-' + fingerprint)
    ),
    artifactIds(evidence, ['desktop-release-evidence'])
  ])
  await output('artifact_ids', installers.join(','))
  await output('evidence_artifact_id', evidenceIds[0])
  await output('source_sha', run.head_sha)
  await output('source_branch', run.head_branch)
}

async function prepare(directory, evidenceDirectory) {
  const target = env.RELEASE_TARGET
  const sites = JSON.parse(env.DASWORK_DESKTOP_RELEASE_SITES || '{}')
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/u.test(target ?? '') || !Object.hasOwn(sites, target)) {
    throw new Error('Select a site configured in DASWORK_DESKTOP_RELEASE_SITES')
  }
  const site = sites[target]
  const address = verifySiteConnection(site.connection, env.DASWORK_DESKTOP_SITE_PUBLIC_KEY)
  if (!address || !/^--dw1~[A-Za-z0-9_.-]+~[A-Za-z0-9_-]{86}$/u.test(site.connection)) {
    throw new Error(
      'The selected site requires a signed connection matching the packaged public key'
    )
  }
  const api = normalizeEnterpriseSiteUrl(site.apiBase ?? address)
  const description = env.RELEASE_DESCRIPTION ?? ''
  if (description.length > 4000) throw new Error('Keep release notes within 4000 characters')
  const files = await readdir(directory)
  const version = /^daswork-(\d+\.\d+\.\d+)-/u.exec(
    files.find((file) => file.startsWith('daswork-')) ?? ''
  )?.[1]
  if (!version || !releaseVersionPattern.test(version))
    throw new Error('The candidate does not contain a stable version')

  const checked = await verifyReleaseAssets(directory, version)
  const checksums = await readFile(checked.manifestPath)
  const assetSha256 = createHash('sha256').update(checksums).digest('hex')
  const ids = (await loadAppToolsReleaseGates())
    .filter((gate) => gate.layer === 'release')
    .map((gate) => gate.id)
  await verifyAppToolsReleaseGates({
    evidenceDirectory,
    commit: env.SOURCE_SHA,
    assetSha256,
    ids
  })

  const lines = checksums.toString('utf8').trimEnd().split('\n')
  const assets = await Promise.all(
    lines.map(async (line) => {
      const [sha256, fileName] = line.split('  ')
      downloadName(fileName, site.connection)
      const { size: sizeBytes } = await stat(join(directory, fileName))
      if (sizeBytes > 1024 ** 3)
        throw new Error('An installer exceeds the site upload limit: ' + fileName)
      return { fileName, sha256, sizeBytes }
    })
  )
  const manifest = {
    version,
    description,
    connection: site.connection,
    assets,
    sourceRepository: env.GITHUB_REPOSITORY,
    sourceBranch: env.SOURCE_BRANCH,
    sourceSha: env.SOURCE_SHA,
    buildRunId: runId(env.BUILD_RUN_ID, 'build_run_id'),
    publishRunId: runId(env.GITHUB_RUN_ID, 'GITHUB_RUN_ID')
  }
  const summary = [
    '## Desktop ' + version,
    '',
    '- Site **' + target + '** (' + address + ')',
    '- Publish API ' + api,
    '- Source `' + manifest.sourceBranch + '` · `' + manifest.sourceSha + '`',
    '- Build [' +
      manifest.buildRunId +
      '](' +
      env.GITHUB_SERVER_URL +
      '/' +
      env.GITHUB_REPOSITORY +
      '/actions/runs/' +
      manifest.buildRunId +
      ')',
    '- Release gates passed for asset-set SHA-256 `' + assetSha256 + '`',
    '',
    '| Installer | Bytes | SHA-256 |',
    '| --- | ---: | --- |',
    ...assets.map(
      (asset) => '| ' + asset.fileName + ' | ' + asset.sizeBytes + ' | `' + asset.sha256 + '` |'
    )
  ]
  await appendFile(env.GITHUB_STEP_SUMMARY, summary.join('\n') + '\n')
  await output('publish_plan', JSON.stringify({ target, api, manifest }))
}

async function publish(directory) {
  const { target, api, manifest } = JSON.parse(env.DESKTOP_PUBLISH_PLAN)
  const tokens = JSON.parse(env.DESKTOP_RELEASE_TOKENS || '{}')
  const token = Object.hasOwn(tokens, target) ? tokens[target] : null
  if (typeof token !== 'string' || !token)
    throw new Error('The approved environment has no token for ' + target)
  const endpoint = api + '/enterprise/desktop-releases'
  async function send(path, options) {
    const response = await fetch(endpoint + path, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(30 * 60_000),
      headers: { ...options.headers, Authorization: 'Bearer ' + token }
    })
    if (!response.ok) {
      const correlation = response.headers.get('x-correlation-id')
      throw new Error(
        'Release API returned HTTP ' +
          response.status +
          (correlation ? ' (' + correlation + ')' : '')
      )
    }
    return response
  }
  for (const { fileName, sha256, sizeBytes } of manifest.assets) {
    const file = join(directory, fileName)
    const info = await stat(file)
    if (!info.isFile() || info.size !== sizeBytes)
      throw new Error('Candidate size changed for ' + fileName)
    const response = await send('/assets/' + sha256, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(sizeBytes) },
      body: createReadStream(file),
      duplex: 'half'
    })
    await response.body?.cancel()
    console.log('Uploaded ' + fileName)
  }
  const response = await send('', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(manifest)
  })
  const published = await response.json()
  if (published.version !== manifest.version)
    throw new Error('The site returned an unexpected release version')
  await appendFile(
    env.GITHUB_STEP_SUMMARY,
    'Desktop ' + published.version + ' published to **' + target + '**.\n'
  )
}

const [operation, directory, evidenceDirectory] = process.argv.slice(2)
if (operation === 'resolve') await resolveRuns()
else if (operation === 'prepare' && directory && evidenceDirectory)
  await prepare(directory, evidenceDirectory)
else if (operation === 'publish' && directory) await publish(directory)
else throw new Error('Expected resolve, prepare <assets> <evidence>, or publish <assets>')
