# C/C++ for Mono Studio (`language-support.cpp`)

Full-featured C and C++ support for **Mono Studio IDE**:

- **IntelliSense & Refactoring (`clangd`)**: Live diagnostics, completions, hover, signature help, go-to-definition/declaration/references, rename, document symbols, code actions / fix-its, and switch header/source (`Alt+O`).
- **Formatting (`clang-format` / `.clang-format`)**: Style and fallback style settings synced directly with `clangd`.
- **Builder (`CMake` / `Make` / `Ninja` / Quick Project)**: Auto-detects `CMakeLists.txt` or `Makefile`, lists targets, streams build output with compiler problem matchers (`gcc`, `clang`, `ld`, `cmake`) into Problems, generates `compile_commands.json`, supports `.mscode/cpp.json` and `CMakePresets.json`, and delegates single-file execution to Code Runner (`coderunner.run`).
- **Libraries Manager (`vcpkg`, `ConanCenter`, custom sources)**: Single unified search across all enabled sources with source tag chips, per-source visibility (`hideFromResults`) and update-check controls (`includeInUpdateCheck`), self-contained store under `~/.mscode/cpp/libraries`, `#include` + build-flag integration helpers, and confirmation-gated updates.

> Note: Interactive stepping debugging (GDB/LLDB DAP) is planned once Mono Studio adds a host Debug Adapter Protocol client.

## Requirements

- **Native (Termux)**: `clang`, `ndk-sysroot`, `make`, optional `cmake`, `ninja`
- **Linux (Alpine proot)**: `clang`, `clang-extra-tools`, `g++`, `make`, `musl-dev`, `linux-headers`, optional `cmake`, `ninja`

When any tool is missing, Mono Studio prompts with a one-tap install dialog for your active terminal backend.

See [docs/cpp-guide.md](docs/cpp-guide.md) for settings, shortcuts, custom JSON schema, and library integration workflows.
