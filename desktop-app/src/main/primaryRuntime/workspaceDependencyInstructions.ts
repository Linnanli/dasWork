import { dirname, join, sep } from 'node:path'

import {
  officeFontConfigFile,
  officeWorkflowFile
} from '../../../../primary-runtime/bundle-manifest.mjs'

import type { PrimaryRuntimeDependencies } from './primaryRuntimeTypes'

export function formatWorkspaceDependencies(dependencies: PrimaryRuntimeDependencies): string {
  const lines = [
    'Use only the following verified Primary Runtime paths. Do not use a system toolchain,',
    'discover a Runtime root, or install dependencies online.'
  ]

  if (dependencies.node) {
    lines.push(
      `Runtime Node: ${formatPathWithVersion(dependencies.node.path, dependencies.node.version)}`
    )
  }

  const nodeModules = nodeModulesRootFrom(dependencies.nodePackages[0]?.path)
  if (nodeModules) {
    lines.push(
      `Runtime Node modules: ${nodeModules}`,
      'Set NODE_PATH to this directory for CommonJS Skill scripts.'
    )
  }

  if (dependencies.python) {
    lines.push(
      `Runtime Python: ${formatPathWithVersion(dependencies.python.path, dependencies.python.version)}`
    )
    const pythonPackages = [...new Set(dependencies.python.packages.map((entry) => entry.path))]
    if (pythonPackages.length > 0) {
      lines.push('Runtime Python packages:')
      for (const path of pythonPackages) lines.push(`- ${path}`)
      lines.push(
        'Set PYTHONPATH to the listed package directories and run Skill scripts with Python -B.'
      )
    }
    const spreadsheetPackage = dependencies.python.packages.find(
      (entry) => entry.name === 'openpyxl'
    )
    if (spreadsheetPackage) {
      lines.push(`Office workflow: ${join(spreadsheetPackage.path, officeWorkflowFile)}`)
    }
  }

  if (dependencies.binaries.length > 0) {
    lines.push('Runtime binaries:')
    for (const entry of dependencies.binaries) lines.push(`- ${entry.name}: ${entry.path}`)
  }

  const pdftoppm = dependencies.binaries.find((entry) => entry.name === 'pdftoppm')
  if (pdftoppm)
    lines.push(`For Skill scripts calling Poppler, prepend ${dirname(pdftoppm.path)} to PATH.`)

  if (dependencies.binaries.some((entry) => entry.name === 'soffice')) {
    const macFlags = process.platform === 'darwin' ? '-env:DASWORK_HEADLESS_NO_IPC=1 ' : ''
    lines.push(
      'For the Claude Skill scripts, set DASWORK_SOFFICE to the listed soffice path.',
      `For DOCX, XLSX, or PPTX to PDF, run the listed soffice path with ${macFlags}--headless --nologo --norestore, -env:UserInstallation=<unique writable profile as a file URI>, and --convert-to pdf --outdir <writable output directory> <input file>.`
    )
  }

  if (dependencies.fonts.length > 0) {
    lines.push('Runtime fonts:')
    for (const entry of dependencies.fonts) lines.push(`- ${entry.name}: ${entry.path}`)
    if (process.platform !== 'win32') {
      lines.push(
        `Office font configuration: ${join(dirname(dependencies.fonts[0].path), officeFontConfigFile)}`,
        'For soffice, set FONTCONFIG_FILE to that path and XDG_CACHE_HOME to a writable directory in the task workspace.'
      )
    }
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
