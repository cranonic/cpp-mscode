// src/builder/buildRunner.ts
// Orchestrates Configure / Build / Rebuild / Clean / Install / Run / compile_commands.json.

import { getRuntimeApi, hasRuntimeApi } from '../util/api';
import { quoteShellArg, runShellCommand } from '../util/exec';
import { exists, joinPath } from '../util/fs';
import { t } from '../util/l10n';
import { getOutputChannel } from '../util/log';
import { restartClangdServer } from '../lsp/serverLifecycle';
import { updateBuilderStatusBar } from '../lsp/statusItem';
import { detectToolchain, getCachedToolchain, type ToolchainToolId } from '../toolchain/detect';
import { promptMissingTool } from '../toolchain/installHints';
import { getInstalledLibraries } from '../libraries/store';
import {
  buildCMakeBuildCommand,
  buildCMakeCleanCommand,
  buildCMakeConfigureCommand,
  buildCMakeInstallCommand,
  parseCMakeHelpTargets,
  readCMakeListsTargets,
} from './cmakeBackend';
import { buildBearMakeCommand, buildMakeCommand, readMakefileTargets } from './makeBackend';
import { clearBuildProblems, publishBuildProblems } from './problemMatcher';
import { loadAllPresets, saveNamedPreset, type CppPreset } from './presets';
import {
  detectWorkspaceProject,
  writeWorkspaceCppConfig,
  type BuildTypeChoice,
  type BuilderToolChoice,
  type DetectedProject,
} from './projectModel';
import { isCppSourceFile, resolveTargetBinaryPath, type BuildTarget } from './targets';

export interface BuilderSnapshot {
  project: DetectedProject | null;
  targets: BuildTarget[];
  selectedTarget: string;
  tool: BuilderToolChoice;
  buildType: BuildTypeChoice;
  kit: string;
  jobs: string;
  cxxStandard: string;
  cStandard: string;
  sanitizers: { address: boolean; undefined: boolean };
  warnings: 'default' | 'wall' | 'strict';
  presets: CppPreset[];
  activePreset: string;
  building: boolean;
  lastExitCode: number | null;
  lastErrorCount: number;
  lastWarningCount: number;
}

const BUILD_CHANNEL = 'C/C++ Build';

let state: BuilderSnapshot = {
  project: null,
  targets: [{ name: 'all', kind: 'utility', source: 'quick' }],
  selectedTarget: 'all',
  tool: 'auto',
  buildType: 'Debug',
  kit: 'auto',
  jobs: 'auto',
  cxxStandard: 'c++20',
  cStandard: 'c17',
  sanitizers: { address: false, undefined: false },
  warnings: 'wall',
  presets: [],
  activePreset: '',
  building: false,
  lastExitCode: null,
  lastErrorCount: 0,
  lastWarningCount: 0,
};

let activeBuildAbort: (() => void) | null = null;
const listeners = new Set<(snap: BuilderSnapshot) => void>();

function emit(): void {
  updateBuilderStatusBar({
    hasProject: Boolean(state.project),
    buildType: state.buildType,
    kitLabel: state.kit,
    targetName: state.selectedTarget || 'all',
    building: state.building,
  });
  listeners.forEach((cb) => cb(state));
}

function patchState(partial: Partial<BuilderSnapshot>): void {
  state = { ...state, ...partial };
  emit();
}

export function getBuilderSnapshot(): BuilderSnapshot {
  return state;
}

export function subscribeBuilder(cb: (snap: BuilderSnapshot) => void): () => void {
  listeners.add(cb);
  cb(state);
  return () => listeners.delete(cb);
}

function readBuilderSetting<T>(key: string, fallback: T): T {
  if (!hasRuntimeApi()) return fallback;
  const val = getRuntimeApi().workspace?.getConfiguration?.('cpp')?.get?.(key);
  return val !== undefined ? (val as T) : fallback;
}

export async function refreshProjectState(): Promise<BuilderSnapshot> {
  const project = await detectWorkspaceProject();
  if (!project) {
    patchState({
      project: null,
      targets: [],
      presets: [],
      selectedTarget: 'all',
    });
    return state;
  }

  let targets: BuildTarget[] = [];
  if (project.kind === 'cmake') {
    targets = await readCMakeListsTargets(project.workspaceRoot);
  } else if (project.kind === 'make') {
    targets = await readMakefileTargets(project.workspaceRoot, project.manifestFile);
  } else {
    targets = [{ name: project.config.target || 'app', kind: 'executable', source: 'quick' }];
  }

  const presets = await loadAllPresets(project.workspaceRoot);
  const selectedTarget =
    project.config.target && targets.some((tItem) => tItem.name === project.config.target)
      ? project.config.target
      : targets[0]?.name || 'all';

  patchState({
    project,
    targets,
    selectedTarget,
    tool: project.config.tool || readBuilderSetting('builder.tool', 'auto'),
    buildType: project.config.buildType || readBuilderSetting('builder.buildType', 'Debug'),
    kit: project.config.compiler || readBuilderSetting('builder.compiler', 'auto'),
    jobs: project.config.jobs || readBuilderSetting('builder.jobs', 'auto'),
    cxxStandard: project.config.cxxStandard || readBuilderSetting('builder.cxxStandard', 'c++20'),
    cStandard: project.config.cStandard || readBuilderSetting('builder.cStandard', 'c17'),
    sanitizers: {
      address: Boolean(project.config.sanitizers?.address),
      undefined: Boolean(project.config.sanitizers?.undefined),
    },
    warnings: project.config.warnings || 'wall',
    presets,
    activePreset: project.config.activePreset || '',
  });
  return state;
}

async function ensureToolAvailable(tool: ToolchainToolId): Promise<boolean> {
  const snap = getCachedToolchain() || (await detectToolchain());
  if (snap.probedInMock) return true;
  if (snap.tools[tool]?.available) return true;
  const outcome = await promptMissingTool(tool);
  return outcome === 'installed' || outcome === 'chosen';
}

async function runBuildStep(cmd: string, cwd: string): Promise<{ exitCode: number; stdout: string; isMockOutput: boolean }> {
  const api = getRuntimeApi();
  const out = getOutputChannel(BUILD_CHANNEL);
  const showOut = readBuilderSetting('builder.showOutputOnBuild', true);
  if (showOut) out.show?.(true);
  out.appendLine(`> ${cmd}`);

  const env = {
    ...readBuilderSetting<Record<string, string>>('builder.env', {}),
    ...(state.project?.config.env || {}),
  };

  const task = runShellCommand(cmd, {
    cwd,
    env,
    onChunk: (chunk) => {
      for (const line of chunk.split(/\r?\n/)) {
        if (line) out.appendLine(line);
      }
    },
  });
  activeBuildAbort = task.terminate;
  const res = await task.promise;
  activeBuildAbort = null;
  if (res.exitCode !== 0 && !res.isMockOutput) {
    api.window?.showErrorMessage?.(
      t('Build failed with exit code {0}.', res.exitCode),
      {
        title: t('Build Error'),
      },
      {
        label: t('Show problems'),
        variant: 'type1',
        onClick: () => api.termis?.setActiveView?.('problems'),
      },
    );
  }
  return res;
}

export async function selectQuickSources(): Promise<void> {
  const api = getRuntimeApi();
  const ws = api.workspace?.workspacePath;
  if (!ws) {
    api.window?.showWarningMessage?.(t('Open a workspace folder first.'));
    return;
  }
  const picked = await api.window?.showFilePicker?.({
    mode: 'multiFile',
    title: t('Select sources…'),
    defaultPath: ws,
    filters: [
      { label: 'C/C++ Sources', extensions: ['c', 'cpp', 'cc', 'cxx', 'h', 'hpp'] },
      { label: 'All Files', extensions: [] },
    ],
  });
  if (!picked) return;
  const files = Array.isArray(picked) ? picked : [picked];
  const cfg = state.project?.config || {};
  await writeWorkspaceCppConfig(ws, { ...cfg, sources: files });
  await refreshProjectState();
}

export async function configureProject(): Promise<boolean> {
  const proj = state.project || (await detectWorkspaceProject());
  if (!proj) return false;
  if (proj.kind !== 'cmake') {
    getOutputChannel(BUILD_CHANNEL).appendLine(t('No CMakeLists.txt detected; configure skipped.'));
    return true;
  }
  if (!(await ensureToolAvailable('cmake'))) return false;

  const installedLibs = await getInstalledLibraries(true);
  const prefixPaths = Array.from(new Set(installedLibs.map((l) => l.rootDir).filter(Boolean)));
  const cmd = buildCMakeConfigureCommand({
    workspaceRoot: proj.workspaceRoot,
    buildDir: proj.buildDir,
    buildType: state.buildType,
    generator: proj.config.generator || readBuilderSetting('builder.generator', 'auto'),
    compiler: state.kit,
    exportCompileCommands: readBuilderSetting('builder.exportCompileCommands', true),
    cmakeArgs: readBuilderSetting<string[]>('builder.cmakeArgs', []),
    prefixPaths,
  });

  patchState({ building: true });
  const res = await runBuildStep(cmd, proj.workspaceRoot);
  patchState({ building: false, lastExitCode: res.exitCode });

  if (res.exitCode === 0) {
    const helpRes = await runShellCommand(
      `cmake --build ${quoteShellArg(proj.buildDir)} --target help`,
      { cwd: proj.workspaceRoot },
    ).promise;
    const discovered = parseCMakeHelpTargets(helpRes.stdout);
    if (discovered.length > 1) {
      patchState({ targets: discovered });
    }
    void restartClangdServer();
  }
  return res.exitCode === 0;
}

export async function buildProject(targetOverride?: string): Promise<boolean> {
  const api = getRuntimeApi();
  const proj = state.project || (await detectWorkspaceProject());
  if (!proj) {
    api.window?.showWarningMessage?.(t('Open a workspace folder to build a project.'));
    return false;
  }

  const out = getOutputChannel(BUILD_CHANNEL);
  if (readBuilderSetting('builder.clearOutputBeforeBuild', true)) {
    out.clear?.();
  }
  clearBuildProblems();

  const preBuild = proj.config.preBuild || readBuilderSetting('builder.preBuild', '');
  if (preBuild) {
    const pre = await runBuildStep(preBuild, proj.workspaceRoot);
    if (pre.exitCode !== 0 && !pre.isMockOutput) return false;
  }

  const targetName = targetOverride || state.selectedTarget || 'all';
  let cmd = '';

  if (proj.kind === 'cmake') {
    if (!(await ensureToolAvailable('cmake'))) return false;
    if (!(await exists(joinPath(proj.buildDir, 'CMakeCache.txt')))) {
      const configured = await configureProject();
      if (!configured) return false;
    }
    cmd = buildCMakeBuildCommand(proj.buildDir, targetName, state.jobs);
  } else if (proj.kind === 'make') {
    if (!(await ensureToolAvailable('make'))) return false;
    cmd = buildMakeCommand({
      makefile: proj.manifestFile,
      targetName,
      jobs: state.jobs,
      makeArgs: readBuilderSetting<string[]>('builder.makeArgs', []),
      compiler: state.kit,
    });
  } else {
    const compilerTool: ToolchainToolId = state.kit === 'clang' ? 'clang++' : 'g++';
    if (!(await ensureToolAvailable(compilerTool))) return false;
    const sources = proj.config.sources?.length
      ? proj.config.sources
      : [api.window?.activeTextEditor?.document?.fsPath].filter((x): x is string => Boolean(x && isCppSourceFile(x)));
    if (sources.length === 0) {
      api.window?.showWarningMessage?.(t('No source files configured. Use "Select sources…" first.'));
      return false;
    }
    const outBin = resolveTargetBinaryPath(proj.workspaceRoot, proj.buildDir, {
      name: targetName,
      kind: 'executable',
      source: 'quick',
    });
    const flags: string[] = [
      `-std=${state.cxxStandard}`,
      state.buildType === 'Debug' ? '-g' : '-O2',
    ];
    if (state.warnings === 'wall') flags.push('-Wall', '-Wextra');
    if (state.warnings === 'strict') flags.push('-Wall', '-Wextra', '-Werror');
    if (state.sanitizers.address) flags.push('-fsanitize=address');
    if (state.sanitizers.undefined) flags.push('-fsanitize=undefined');
    for (const inc of proj.config.includeDirs || []) flags.push(`-I${quoteShellArg(inc)}`);
    for (const libDir of proj.config.libDirs || []) flags.push(`-L${quoteShellArg(libDir)}`);
    for (const lib of proj.config.libs || []) flags.push(`-l${quoteShellArg(lib)}`);

    cmd = `mkdir -p ${quoteShellArg(proj.buildDir)} && ${quoteShellArg(compilerTool)} ${flags.join(' ')} ${sources.map(quoteShellArg).join(' ')} -o ${quoteShellArg(outBin)}`;
  }

  patchState({ building: true });
  const res = await runBuildStep(cmd, proj.workspaceRoot);

  let errorCount = 0;
  let warningCount = 0;
  if (readBuilderSetting('builder.problemMatchers', true)) {
    const problems = publishBuildProblems(res.stdout, proj.workspaceRoot);
    errorCount = problems.filter((p) => p.severity === 'error').length;
    warningCount = problems.filter((p) => p.severity === 'warning').length;
  }

  patchState({
    building: false,
    lastExitCode: res.exitCode,
    lastErrorCount: errorCount,
    lastWarningCount: warningCount,
  });

  if (res.exitCode === 0) {
    const postBuild = proj.config.postBuild || readBuilderSetting('builder.postBuild', '');
    if (postBuild) {
      await runBuildStep(postBuild, proj.workspaceRoot);
    }
  }
  return res.exitCode === 0;
}

export async function cleanProject(): Promise<boolean> {
  const api = getRuntimeApi();
  const proj = state.project || (await detectWorkspaceProject());
  if (!proj) return false;
  if (readBuilderSetting('builder.confirmClean', true)) {
    const yes = t('Clean');
    const picked = await api.window?.showModalDialog?.({
      title: t('Clean Build'),
      message: t('Clean build artifacts for {0}?', proj.workspaceRoot),
      buttons: [yes, t('Cancel')],
    });
    if (picked !== yes) return false;
  }

  const cmd =
    proj.kind === 'cmake'
      ? buildCMakeCleanCommand(proj.buildDir)
      : proj.kind === 'make'
        ? buildMakeCommand({ makefile: proj.manifestFile, targetName: 'clean' })
        : `rm -rf ${quoteShellArg(proj.buildDir)}`;
  patchState({ building: true });
  const res = await runBuildStep(cmd, proj.workspaceRoot);
  clearBuildProblems();
  patchState({ building: false, lastExitCode: res.exitCode, lastErrorCount: 0, lastWarningCount: 0 });
  return res.exitCode === 0;
}

export async function rebuildProject(): Promise<boolean> {
  await cleanProject();
  return buildProject();
}

export async function installProject(): Promise<boolean> {
  const proj = state.project || (await detectWorkspaceProject());
  if (!proj) return false;
  const cmd =
    proj.kind === 'cmake'
      ? buildCMakeInstallCommand(proj.buildDir)
      : buildMakeCommand({ makefile: proj.manifestFile, targetName: 'install' });
  patchState({ building: true });
  const res = await runBuildStep(cmd, proj.workspaceRoot);
  patchState({ building: false, lastExitCode: res.exitCode });
  return res.exitCode === 0;
}

export async function generateCompileCommands(): Promise<boolean> {
  const proj = state.project || (await detectWorkspaceProject());
  if (!proj) return false;
  if (proj.kind === 'cmake') {
    return configureProject();
  }
  if (proj.kind === 'make') {
    const snap = getCachedToolchain() || (await detectToolchain());
    const cmd = buildBearMakeCommand({ makefile: proj.manifestFile }, snap.tools.bear.available);
    const res = await runBuildStep(cmd, proj.workspaceRoot);
    if (res.exitCode === 0) void restartClangdServer();
    return res.exitCode === 0;
  }
  return false;
}

export async function runActiveFileOrTarget(preferSingleFile = false): Promise<void> {
  const api = getRuntimeApi();
  if (preferSingleFile || !state.project || (state.project.kind === 'quick' && !state.project.config.sources?.length)) {
    try {
      await api.commands.executeCommand('coderunner.run');
    } catch {
      api.window?.showInformationMessage?.(t('Install Code Runner or configure a CMake/Make project target to run.'));
    }
    return;
  }

  const built = await buildProject();
  if (!built) return;
  const targetObj = state.targets.find((item) => item.name === state.selectedTarget) || {
    name: state.selectedTarget || 'app',
    kind: 'executable' as const,
    source: state.project.kind === 'cmake' ? ('cmake' as const) : state.project.kind === 'make' ? ('make' as const) : ('quick' as const),
  };
  const binPath = resolveTargetBinaryPath(state.project.workspaceRoot, state.project.buildDir, targetObj);
  await runBuildStep(quoteShellArg(binPath), state.project.workspaceRoot);
}

export function setBuilderOption<K extends keyof BuilderSnapshot>(key: K, value: BuilderSnapshot[K]): void {
  patchState({ [key]: value } as Partial<BuilderSnapshot>);
  if (state.project) {
    const nextCfg = { ...state.project.config };
    if (key === 'selectedTarget') nextCfg.target = value as string;
    if (key === 'buildType') nextCfg.buildType = value as BuildTypeChoice;
    if (key === 'kit') nextCfg.compiler = value as string;
    if (key === 'tool') nextCfg.tool = value as BuilderToolChoice;
    if (key === 'jobs') nextCfg.jobs = value as string;
    if (key === 'cxxStandard') nextCfg.cxxStandard = value as string;
    if (key === 'cStandard') nextCfg.cStandard = value as string;
    if (key === 'sanitizers') nextCfg.sanitizers = value as { address: boolean; undefined: boolean };
    if (key === 'warnings') nextCfg.warnings = value as 'default' | 'wall' | 'strict';
    void writeWorkspaceCppConfig(state.project.workspaceRoot, nextCfg);
  }
}

export async function applyPreset(presetName: string): Promise<void> {
  const preset = state.presets.find((p) => p.name === presetName);
  if (!preset || !state.project) return;
  patchState({
    activePreset: preset.name,
    tool: preset.tool || state.tool,
    buildType: preset.buildType || state.buildType,
    kit: preset.compiler || state.kit,
    cxxStandard: preset.cxxStandard || state.cxxStandard,
  });
  await writeWorkspaceCppConfig(state.project.workspaceRoot, {
    ...state.project.config,
    activePreset: preset.name,
    tool: preset.tool || state.tool,
    buildType: preset.buildType || state.buildType,
    compiler: preset.compiler || state.kit,
  });
}

export async function saveCurrentAsPreset(name: string): Promise<void> {
  if (!state.project || !name.trim()) return;
  const presets = await saveNamedPreset(state.project.workspaceRoot, {
    name: name.trim(),
    tool: state.tool,
    buildType: state.buildType,
    compiler: state.kit,
    cxxStandard: state.cxxStandard,
    cStandard: state.cStandard,
  });
  patchState({ presets, activePreset: name.trim() });
}

export function cancelActiveBuild(): void {
  activeBuildAbort?.();
}
