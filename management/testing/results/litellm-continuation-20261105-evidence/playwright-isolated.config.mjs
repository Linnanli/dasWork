import base from '../../../frontend/playwright.config.ts';
import { fileURLToPath } from 'node:url';
const path = value => fileURLToPath(new URL(value, import.meta.url));
export default { ...base, testDir: path('../../../frontend/tests'), globalTeardown: path('../../../frontend/tests/fixtures/cleanup.ts'), outputDir: path('./multi_native/native-round1'), reporter: [['list'], ['junit', { outputFile: path('./multi_native/playwright.xml') }]] };
