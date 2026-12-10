# C/C++ for Mono Studio — User Guide

## 1. IntelliSense & `clangd` Settings

All `cpp.clangd.*` settings dynamically configure the `clangd` command line and automatically restart `clangd` when changed. Legacy `lsp.c.enabled` and `lsp.cpp.*` keys remain supported as fallback aliases.

- `cpp.clangd.path`: Path or binary name (`clangd`).
- `cpp.clangd.backgroundIndex`: Enable background symbol indexing (`--background-index`).
- `cpp.clangd.clangTidy`: Enable `--clang-tidy` diagnostics (reads `.clang-tidy`).
- `cpp.clangd.headerInsertion`: `iwyu` or `never`.
- `cpp.clangd.compileCommandsDir`: Custom directory for `compile_commands.json`.
- `cpp.format.style` & `cpp.format.fallbackStyle`: Configure `.clang-format` / `--fallback-style`.

## 2. Builder

Open the **C/C++** Activity Bar panel to build multi-file projects or delegate single-file execution to **Code Runner** (`coderunner.run`):

- **CMake**: Automatically detects `CMakeLists.txt`, runs configure with `-DCMAKE_EXPORT_COMPILE_COMMANDS=ON`, discovers targets, and parses compiler diagnostics into Problems.
- **Make**: Detects `Makefile` / `makefile` / `GNUmakefile`, extracts targets, and can wrap `make` with `bear` to produce `compile_commands.json`.
- **Quick Project**: Select files or folders directly and build with `g++` / `clang++`; settings and presets save to `.mscode/cpp.json`.

## 3. Libraries Manager

Searches **vcpkg**, **ConanCenter**, and user-added **Custom Sources** in one unified list with source tag chips:

- Use **Sources** to enable/disable sources, toggle **Include in update check**, toggle **Hide results**, reorder priority, or store optional auth tokens in extension secret storage.
- Open any library tab to inspect versions, dependencies, and **Use in your project** integration actions (`#include` copy/insert, compiler flags, and one-tap updates to `compile_flags.txt`, `CMakeLists.txt`, `Makefile`, or `.mscode/cpp.json`).

### Custom JSON Index Schema

```json
[
  {
    "name": "my-header-lib",
    "version": "1.2.0",
    "description": "Single-header utility library",
    "headers": ["my_lib/core.hpp"],
    "includeDir": "include",
    "libs": [],
    "archive": "https://example.com/my-header-lib-1.2.0.tar.gz",
    "sha256": "<optional-64-hex-sha256>",
    "headerOnly": true
  }
]
```
