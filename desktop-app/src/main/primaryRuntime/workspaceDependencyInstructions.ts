import { sep } from 'node:path'

import type { PrimaryRuntimeDependencies } from './primaryRuntimeTypes'

export function formatWorkspaceDependencies(dependencies: PrimaryRuntimeDependencies): string {
  const lines = [
    'Use only the following verified Primary Runtime paths. Do not use a system toolchain,',
    'discover a Runtime root, or install dependencies online.'
  ]

  const officecli = dependencies.binaries.find((entry) => entry.name === 'officecli')
  if (officecli) {
    lines.push(
      `OfficeCLI: ${officecli.path}`,
      'Use OfficeCLI for Word, Excel, and PowerPoint files; call this exact binary path and do not fall back to PATH lookup or online installation.'
    )
  }

  if (dependencies.node) {
    lines.push(
      `Runtime Node: ${formatPathWithVersion(dependencies.node.path, dependencies.node.version)}`
    )
  }

  const nodeModules = nodeModulesRootFrom(dependencies.nodePackages[0]?.path)
  if (nodeModules) lines.push(`Runtime Node modules: ${nodeModules}`)

  if (dependencies.python) {
    lines.push(
      `Runtime Python: ${formatPathWithVersion(dependencies.python.path, dependencies.python.version)}`
    )
    const pythonPackages = [...new Set(dependencies.python.packages.map((entry) => entry.path))]
    if (pythonPackages.length > 0) {
      lines.push('Runtime Python packages:')
      for (const path of pythonPackages) lines.push(`- ${path}`)
    }
  }

  if (dependencies.binaries.length > 0) {
    lines.push('Runtime binaries:')
    for (const entry of dependencies.binaries) lines.push(`- ${entry.name}: ${entry.path}`)
  }

  if (dependencies.binaries.some((entry) => entry.name === 'soffice')) {
    const macFlags = process.platform === 'darwin' ? '-env:DASWORK_HEADLESS_NO_IPC=1 ' : ''
    lines.push(
      `For DOCX, XLSX, or PPTX to PDF, run the listed soffice path with ${macFlags}--headless --nologo --norestore, -env:UserInstallation=<unique writable profile as a file URI>, and --convert-to pdf --outdir <writable output directory> <input file>.`
    )
  }

  if (dependencies.fonts.length > 0) {
    lines.push('Runtime fonts:')
    for (const entry of dependencies.fonts) lines.push(`- ${entry.name}: ${entry.path}`)
  }

  return `${lines.join('\n')}\n`
}

function formatPathWithVersion(path: string, version?: string): string {
  return version ? `${path} (${version})` : path
}

export function nodeModulesRootFrom(path: string | undefined): string | null {
  if (!path) return null
  const segments = path.split(sep)
  const nodeModulesIndex = segments.lastIndexOf('node_modules')
  if (nodeModulesIndex < 0) return null
  return segments.slice(0, nodeModulesIndex + 1).join(sep) || sep
}
