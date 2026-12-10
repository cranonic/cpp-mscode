# Changelog

## 2.0.0
- Modular TypeScript rewrite with full `manifest.json`, `manifest.nls.json`, `l10n`, snippets, and C/C++ language configuration.
- Wired all `cpp.clangd.*` and `cpp.format.*` settings (plus legacy `lsp.c.*` / `lsp.cpp.*` aliases) dynamically to `clangd`.
- Added Switch Header/Source (`Alt+O`) via `lsp.sendRequest`.
- Added C/C++ Builder (CMake, Make, Ninja, Quick Project), compiler problem matcher, target runner, presets, and `compile_commands.json` generator.
- Added C/C++ Libraries Manager with merged search across `vcpkg`, `ConanCenter`, and custom JSON/git sources, update checker with confirmation dialog, and project integration helpers.
- Added Toolchain detection and install prompts for Termux native and Alpine proot.
- Removed startup/shutdown notification spam and inaccurate debugging claims.

## 1.0.4
- Initial `clangd` launcher extension for Mono Studio.
