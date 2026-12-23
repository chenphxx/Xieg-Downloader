# Repository Guidelines

## Project Structure & Module Organization

Xieg-Downloader is a dependency-free Manifest V3 extension for Edge and Chromium. `manifest.json` registers its runtime entry points.

- `background.js`: service worker, network sniffing, downloads, and message routing
- `common/`: shared constants, utilities, ZIP creation, and updater logic
- `content/`: page scanning, selection, drag-and-drop, and shortcuts
- `page/`: platform-specific Douyin, TikTok, and X page integrations
- `popup/`, `imagePage/`, `options/`, `update/`, `ui/`: extension pages and shared UI
- `offscreen.*` and `assets/`: notification sounds and static resources
- `scripts/`: validation and release automation

Co-locate feature JavaScript, CSS, and HTML; do not commit `dist/` output.

## Build, Test, and Development Commands

No build step exists. Load the repository root as an unpacked extension; after edits, reload it from `edge://extensions/` or `chrome://extensions/` and refresh affected pages.

- `npm run check`: syntax-checks every JavaScript file with `node --check` and parses the manifest, locale, and package JSON files
- `pwsh ./scripts/release.ps1 -Version <x.y.z>`: checks for a clean worktree and matching `manifest.json` and `package.json` versions, runs validation, and creates a ZIP plus SHA-256 file in `dist/`
- `-Publish` additionally creates a GitHub Release using authenticated `gh` CLI

For releases, synchronize the version in `manifest.json`, `package.json`, `options/options.html`, and `CHANGELOG.md` first.

## Coding Style & Naming Conventions

Use four-space indentation, semicolons, double-quoted JavaScript strings, and Allman braces with opening braces on their own line. Use `lowerCamelCase` for variables and functions, `UPPER_SNAKE_CASE` for shared constants, and lowercase kebab-case filenames such as `auto-update.js` and `x-buttons.js`. Keep interface text, comments, and changelog entries in Simplified Chinese, following existing JSDoc conventions. No formatter or linter is configured; avoid unrelated formatting changes.

## Testing Guidelines

No automated test framework or coverage target exists. Run `npm run check` after every change. Manually test browser-facing changes in Edge or Chromium using representative DOM, CSS, audio, document, and network resources. Check `page/` changes on the affected platform, including SPA navigation, button placement, and download options. Report tested scenarios and gaps.

## Commit & Pull Request Guidelines

History follows Conventional Commits, most commonly `fix:` and `feat:`, followed by a concise Chinese description, for example `fix: 修复抖音图文下载按钮定位`. Use the same `<type>: <description>` form and add a scope only when it clarifies the affected area.

Pull requests should explain the changed behavior, affected areas and platforms, validation performed, and any linked issue. Include before-and-after screenshots or a recording for visible UI changes. Keep changes focused and disclose incomplete checks.
