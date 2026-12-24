import JSZip from 'jszip';
import YAML from 'yaml';

const maxManifestBytes = 1024 * 1024;

function skillManifest(files: JSZip.JSZipObject[]) {
  const entries = files.filter(item => !item.dir && !item.name.startsWith('__MACOSX/') && !/(^|\/)\.DS_Store$/.test(item.name));
  const root = entries[0]?.name.split('/')[0];
  const prefix = root && entries.every(item => item.name.startsWith(root + '/')) ? root + '/' : '';
  return entries.find(item => item.name === prefix + 'SKILL.md');
}

// JSZip exposes internalStream on entries but only declares the stream helper in its typings.
// Limit actual output before collecting it, without inflating any other ZIP entry.
function readManifest(entry: JSZip.JSZipObject) {
  const source = entry as JSZip.JSZipObject & { internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array> };
  return new Promise<Uint8Array>((resolve, reject) => {
    const stream = source.internalStream('uint8array');
    const bytes = new Uint8Array(maxManifestBytes);
    let length = 0;
    stream.on('data', chunk => {
      if (length + chunk.length > bytes.length) {
        stream.pause();
        reject(new Error('Manifest exceeds 1 MiB'));
        return;
      }
      bytes.set(chunk, length);
      length += chunk.length;
    }).on('end', () => resolve(bytes.subarray(0, length))).on('error', reject).resume();
  });
}

function text(value: unknown, limit: number) {
  return typeof value === 'string' && value.length <= limit ? value.trim() : '';
}

function skillVersion(value: unknown) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > 100) throw new Error('Invalid Skill version');
  return value.trim();
}

export async function readArchiveMetadata(file: Blob, type: 'SKILL' | 'PLUGIN') {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const files = Object.values(zip.files);
  if (files.length > 1000) throw new Error('Too many ZIP entries');
  const plugins = files.filter(item => !item.dir && ['.codex-plugin/plugin.json', 'plugin.json'].includes(item.name));
  const entry = type === 'SKILL' ? skillManifest(files) : plugins.length === 1 ? plugins[0] : undefined;
  if (!entry || entry.unsafeOriginalName !== entry.name) throw new Error('Missing or ambiguous manifest');
  const data = new TextDecoder('utf-8', { fatal: true }).decode(await readManifest(entry));
  let manifest: Record<string, unknown>;
  if (type === 'SKILL') {
    // Older SKILL.md files can omit front matter. A broken header is not a missing field.
    if (!/^---[ \t]*(?:\r?\n|$)/.test(data)) return { name: '', version: '', description: '' };
    const header = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m.exec(data);
    if (!header) throw new Error('Unclosed SKILL.md front matter');
    // Keep numeric-looking names and versions such as 012 and 1.20 verbatim.
    manifest = YAML.parse(header[1], { schema: 'failsafe', customTags: ['null'], maxAliasCount: 0 }) ?? {};
  } else {
    manifest = JSON.parse(data);
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw new Error('Invalid manifest');
  const description = text(manifest.description, 2048);
  const name = typeof manifest.name === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(manifest.name) ? manifest.name : '';
  if (type === 'PLUGIN') {
    // The gateway compares the submitted values with the original JSON strings.
    const version = text(manifest.version, 100);
    if (manifest.version != null && manifest.version !== version) throw new Error('Invalid plugin version');
    return { name, version, description };
  }
  if (manifest.name != null && manifest.name !== '' && !name) throw new Error('Invalid Skill name');
  const metadata = manifest.metadata;
  const nestedVersion = metadata && typeof metadata === 'object' && 'version' in metadata ? metadata.version : undefined;
  return { name, version: skillVersion(manifest.version) || skillVersion(nestedVersion), description };
}
