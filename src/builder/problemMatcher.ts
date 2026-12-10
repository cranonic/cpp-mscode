// src/builder/problemMatcher.ts
// Parses gcc, clang, ld, and cmake build diagnostics and publishes them to Mono Studio Problems.

import { getRuntimeApi, hasRuntimeApi } from '../util/api';
import { joinPath, normalizePath } from '../util/fs';

export type DiagnosticSource = 'gcc' | 'clang' | 'ld' | 'cmake';

export interface ParsedProblem {
  filePath: string;
  line: number;
  column: number;
  severity: 'error' | 'warning' | 'info';
  message: string;
  source: DiagnosticSource;
  code?: string;
}

// Monaco MarkerSeverity numeric values
const SEVERITY_ERROR = 8;
const SEVERITY_WARNING = 4;
const SEVERITY_INFO = 2;

const GCC_CLANG_RE =
  /^(.+?):(\d+)(?::(\d+))?:\s*(fatal error|error|warning|note):\s*(.+?)(?:\s*\[([^\]]+)\])?$/i;
const LD_FILE_RE = /^(.+?):(\d+):\s*(undefined reference to .+|multiple definition of .+)$/i;
const CMAKE_BLOCK_RE = /^CMake\s+(Error|Warning)\s+at\s+(.+?):(\d+)\s*\(([^)]+)\):/i;

function resolveDiagnosticPath(rawPath: string, workspaceRoot: string): string {
  const cleaned = normalizePath(rawPath.trim());
  if (!cleaned) return workspaceRoot;
  if (cleaned.startsWith('/') || /^[A-Za-z]:\//.test(cleaned)) return cleaned;
  return joinPath(workspaceRoot, cleaned);
}

export function parseBuildProblems(output: string, workspaceRoot: string): ParsedProblem[] {
  const problems: ParsedProblem[] = [];
  const lines = output.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]?.trimEnd() || '';
    if (!line) continue;

    // 1. CMake multi-line block header
    const cm = CMAKE_BLOCK_RE.exec(line);
    if (cm) {
      const sev = cm[1].toLowerCase() === 'warning' ? 'warning' : 'error';
      const filePath = resolveDiagnosticPath(cm[2], workspaceRoot);
      const lineNum = Math.max(1, Number(cm[3] || 1));
      const nextLine = (lines[i + 1] || '').trim();
      problems.push({
        filePath,
        line: lineNum,
        column: 1,
        severity: sev,
        message: nextLine ? `${cm[4]}: ${nextLine}` : `CMake ${sev} in ${cm[4]}`,
        source: 'cmake',
      });
      continue;
    }

    // 2. gcc / clang compiler diagnostics
    const gc = GCC_CLANG_RE.exec(line);
    if (gc) {
      const kind = gc[4].toLowerCase();
      const severity: ParsedProblem['severity'] =
        kind === 'note' ? 'info' : kind === 'warning' ? 'warning' : 'error';
      const code = gc[6]?.trim();
      const isClangHint = Boolean(code && (code.startsWith('-W') || code === 'clang'));
      problems.push({
        filePath: resolveDiagnosticPath(gc[1], workspaceRoot),
        line: Math.max(1, Number(gc[2] || 1)),
        column: Math.max(1, Number(gc[3] || 1)),
        severity,
        message: gc[5].trim(),
        source: isClangHint ? 'clang' : 'gcc',
        code,
      });
      continue;
    }

    // 3. ld linker errors
    const ld = LD_FILE_RE.exec(line);
    if (ld) {
      problems.push({
        filePath: resolveDiagnosticPath(ld[1], workspaceRoot),
        line: Math.max(1, Number(ld[2] || 1)),
        column: 1,
        severity: 'error',
        message: ld[3].trim(),
        source: 'ld',
      });
    }
  }

  return problems;
}

let diagnosticCollection: {
  set: (uri: string, diagnostics: unknown[]) => void;
  clear: () => void;
  dispose: () => void;
} | null = null;

function ensureCollection() {
  if (diagnosticCollection) return diagnosticCollection;
  if (!hasRuntimeApi()) return null;
  const api = getRuntimeApi();
  if (typeof api.languages?.createDiagnosticCollection !== 'function') return null;
  diagnosticCollection = api.languages.createDiagnosticCollection('cpp-build');
  return diagnosticCollection;
}

export function clearBuildProblems(): void {
  diagnosticCollection?.clear();
}

export function disposeBuildProblems(): void {
  diagnosticCollection?.dispose();
  diagnosticCollection = null;
}

export function publishBuildProblems(output: string, workspaceRoot: string): ParsedProblem[] {
  const parsed = parseBuildProblems(output, workspaceRoot);
  const col = ensureCollection();
  if (!col) return parsed;

  col.clear();
  const byFile = new Map<string, ParsedProblem[]>();
  for (const item of parsed) {
    const list = byFile.get(item.filePath) || [];
    list.push(item);
    byFile.set(item.filePath, list);
  }

  for (const [filePath, items] of byFile.entries()) {
    const uri = filePath.startsWith('file://') ? filePath : `file://${filePath}`;
    const markers = items.map((p) => ({
      severity:
        p.severity === 'error'
          ? SEVERITY_ERROR
          : p.severity === 'warning'
            ? SEVERITY_WARNING
            : SEVERITY_INFO,
      message: p.message,
      source: p.source,
      code: p.code,
      startLineNumber: p.line,
      startColumn: p.column,
      endLineNumber: p.line,
      endColumn: p.column + 1,
    }));
    col.set(uri, markers);
  }

  return parsed;
}
