# Publishing checklist

This package is not published yet. Before publishing:

1. Replace the repository URL and maintainer metadata in `package.json`.
2. Confirm the npm package name is available and that you control the publisher account.
3. Verify `@opencode/plugin` API compatibility with the targeted OpenCode release.
4. Implement and test the TUI part against a real OpenCode installation.
5. Run:
   ```bash
   bun install
   bun run typecheck
   bun test
   npm pack --dry-run
   ```
6. Review the package contents and README.
7. Publish:
   ```bash
   npm login
   npm publish
   ```
8. Test installation from npm:
   ```bash
   opencode plugin add opencode-context-sentinel@0.1.0
   ```

Do not advertise the package as production-ready until the installed-package test passes.
