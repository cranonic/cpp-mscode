// src/lsp/clangdConfig.ts
// Language configuration (comments, brackets, Doxygen onEnterRules, indentation) & .clangd/.clang-format helpers.

import { getRuntimeApi, type Disposable } from '../util/api';
import { joinPath, readTextSafe, writeTextSafe } from '../util/fs';
import { CPP_LANGS } from './clangdCommand';

export function registerCppLanguageConfigurations(): Disposable[] {
  const api = getRuntimeApi();
  if (typeof api.languages?.setLanguageConfiguration !== 'function') {
    return [];
  }

  const sharedConfig = {
    comments: {
      lineComment: '//',
      blockComment: ['/*', '*/'] as [string, string],
    },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
    ] as Array<[string, string]>,
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"', notIn: ['string'] },
      { open: "'", close: "'", notIn: ['string', 'comment'] },
      { open: '/*', close: ' */', notIn: ['string'] },
    ],
    surroundingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
      { open: '<', close: '>' },
    ],
    indentationRules: {
      increaseIndentPattern: /^((?!\/\/).)*(\{[^}"'`]*|\([^)"'`]*|\[[^\]"'`]*)$/,
      decreaseIndentPattern: /^\s*(\}|\]|\)).*$/,
    },
    wordPattern: /(-?\d*\.\d\w*)|([^`~!@#%^&*()\-=+[{\]}\\|;:'",.<>/?\s]+)/g,
    onEnterRules: [
      {
        // /** ... */ doc comment continuation
        beforeText: /^\s*\/\*\*(?!\/)([^*]|\*(?!\/))*$/,
        afterText: /^\s*\*\/$/,
        action: { indent: 'indentOutdent', appendText: ' * ' },
      },
      {
        beforeText: /^\s*\/\*\*(?!\/)([^*]|\*(?!\/))*$/,
        action: { indent: 'none', appendText: ' * ' },
      },
      {
        beforeText: /^(\t|[ ])*[ ]\*([ ]([^*]|\*(?!\/))*)?$/,
        action: { indent: 'none', appendText: '* ' },
      },
      {
        beforeText: /^(\t|[ ])*[ ]\*\/\s*$/,
        action: { indent: 'none', removeText: 1 },
      },
    ],
  };

  const disposables: Disposable[] = [];
  for (const lang of CPP_LANGS) {
    try {
      disposables.push(api.languages.setLanguageConfiguration(lang, sharedConfig));
    } catch {
      /* ignore if host lacks language configuration support */
    }
  }
  return disposables;
}

export async function ensureClangdIncludeFlags(
  workspaceRoot: string,
  includeDirs: string[],
  extraFlags: string[] = [],
): Promise<{ path: string; nextContent: string; prevContent: string }> {
  const filePath = joinPath(workspaceRoot, 'compile_flags.txt');
  const prevContent = (await readTextSafe(filePath)) ?? '';
  const existingLines = prevContent
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const desired = new Set(existingLines);
  for (const dir of includeDirs) {
    if (dir.trim()) desired.add(`-I${dir.trim()}`);
  }
  for (const flag of extraFlags) {
    if (flag.trim()) desired.add(flag.trim());
  }

  const nextContent = Array.from(desired).join('\n') + '\n';
  return { path: filePath, nextContent, prevContent };
}

export async function writeCompileFlags(
  workspaceRoot: string,
  includeDirs: string[],
  extraFlags: string[] = [],
): Promise<string> {
  const { path, nextContent } = await ensureClangdIncludeFlags(
    workspaceRoot,
    includeDirs,
    extraFlags,
  );
  await writeTextSafe(path, nextContent);
  return path;
}
