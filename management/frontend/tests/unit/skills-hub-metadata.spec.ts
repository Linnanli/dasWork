import { expect, test } from '@playwright/test';
import JSZip from 'jszip';
import { readArchiveMetadata } from '../../src/pages/admin/skills-hub/archiveMetadata.js';

async function archive(files: Record<string, string>) {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(files)) zip.file(path, content);
  return new Blob([await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })]);
}

const skill = '---\nname: meeting-minutes\ndescription: >-\n  Summarize decisions:\n  include owners.\nmetadata:\n  version: "2.1.0"\n---\n# Body';
const plugin = { name: 'team-writing', description: '团队写作', version: '1.2.3' };

test('Skill 支持单层目录、YAML 多行描述、BOM 和 metadata.version', async () => {
  const file = await archive({
    'meeting/SKILL.md': '\uFEFF' + skill.replaceAll('\n', '\r\n'),
    'meeting/templates/SKILL.md': 'unrelated', '__MACOSX/._SKILL.md': '', '.DS_Store': ''
  });
  expect(await readArchiveMetadata(file, 'SKILL')).toEqual({
    name: 'meeting-minutes', description: 'Summarize decisions: include owners.', version: '2.1.0'
  });
});

test('Skill 优先使用顶层版本，不从正文或其他文件推断缺少的字段', async () => {
  const declared = await archive({ 'SKILL.md': skill.replace('metadata:', 'version: 3.0.0\nmetadata:') });
  expect((await readArchiveMetadata(declared, 'SKILL')).version).toBe('3.0.0');
  const plain = await archive({ 'SKILL.md': '---\nname: report\ndescription: "周报: 进展"\n---\nversion: 9.9.9' });
  expect(await readArchiveMetadata(plain, 'SKILL')).toEqual({ name: 'report', description: '周报: 进展', version: '' });
});

test('Skill 分别识别缺失的名称和版本，保留数字形式的原文', async () => {
  const parse = async (body: string) => readArchiveMetadata(await archive({ 'SKILL.md': body }), 'SKILL');
  for (const body of ['# Legacy\nname: ignored\nversion: 4.0.0', '---\n---\n# Empty', '---\nname:\nversion: null\n---']) {
    expect(await parse(body)).toEqual({ name: '', version: '', description: '' });
  }
  expect(await parse('---\nmetadata:\n  version: 1.20\n---')).toMatchObject({ name: '', version: '1.20' });
  expect(await parse('---\nname: 012\nversion: 2.0\n---')).toMatchObject({ name: '012', version: '2.0' });
});

test('Skill 清单格式错误或字段无效时不能视为字段缺失', async () => {
  for (const body of ['---\nname: unclosed', '---\nname: [broken\n---', '---\nname: invalid name\n---',
    '---\nversion: [1, 2]\n---', '---\nmetadata:\n  version: ' + 'x'.repeat(101) + '\n---']) {
    await expect(readArchiveMetadata(await archive({ 'SKILL.md': body }), 'SKILL')).rejects.toThrow();
  }
});

test('Plugin 使用自己的清单，忽略内含 Skill、MCP 和 Hook', async () => {
  for (const path of ['.codex-plugin/plugin.json', 'plugin.json']) {
    const file = await archive({ [path]: JSON.stringify(plugin), 'skills/meeting/SKILL.md': skill,
      '.mcp.json': 'unrelated', 'hooks/hooks.json': 'unrelated' });
    expect(await readArchiveMetadata(file, 'PLUGIN')).toEqual(plugin);
    await expect(readArchiveMetadata(file, 'SKILL')).rejects.toThrow();
  }
});

test('Plugin 必须提供有效名称，只有省略版本时才允许补填', async () => {
  const parse = async (manifest: object) => readArchiveMetadata(await archive({ 'plugin.json': JSON.stringify(manifest) }), 'PLUGIN');
  for (const name of [undefined, null, '', ' demo ', 'MyPlugin', 'a'.repeat(65)]) {
    expect((await parse({ name })).name).toBe('');
  }
  expect(await parse({ name: 'demo' })).toEqual({ name: 'demo', version: '', description: '' });
  for (const version of [42, ' 1.0.0 ', 'v'.repeat(101)]) {
    await expect(parse({ name: 'demo', version })).rejects.toThrow('Invalid plugin version');
  }
});

test('损坏的归档、异常路径、歧义清单和 YAML 别名不参与自动填充', async () => {
  await expect(readArchiveMetadata(new Blob(['broken']), 'SKILL')).rejects.toThrow();
  await expect(readArchiveMetadata(await archive({ '../SKILL.md': skill }), 'SKILL')).rejects.toThrow();
  await expect(readArchiveMetadata(await archive({ 'SKILL.md': '---\nname: &x demo\ndescription: *x\n---' }), 'SKILL')).rejects.toThrow();
  for (const file of [await archive({ 'plugin.json': 'broken' }), await archive({ 'plugin.json': '{}', '.codex-plugin/plugin.json': '{}' })]) {
    await expect(readArchiveMetadata(file, 'PLUGIN')).rejects.toThrow();
  }
});

test('按解压后的清单大小限制预览，不读取无关内容', async () => {
  const large = 'x'.repeat(1024 * 1024 + 1);
  const pluginZip = await archive({ 'plugin.json': JSON.stringify(plugin), 'docs/guide.md': large });
  expect(await readArchiveMetadata(pluginZip, 'PLUGIN')).toEqual(plugin);
  await expect(readArchiveMetadata(await archive({ 'SKILL.md': skill + large }), 'SKILL')).rejects.toThrow(/1 MiB/);
});
