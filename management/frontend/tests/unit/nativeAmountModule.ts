import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

export const nativeAmountModule = {} as typeof import('../../src/utils/nativeAmount.js');
runInNewContext(ts.transpileModule(readFileSync(new URL('../../src/utils/nativeAmount.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText, { exports: nativeAmountModule });
