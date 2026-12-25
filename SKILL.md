---
name: chrome-devtools-runner
description: Use when Codex needs to validate a web application in a real browser through Chrome DevTools MCP. This applies even when the request is vague, such as "ブラウザで確認して", "画面を確認して", "実際に操作して", "ユーザー目線で見て", or "ログインして試して". Prefer this skill for login flows, UI regression checks, playback checks, browser-driven acceptance tests, and user-visible behavior verification on local or remote sites.
---

# Chrome DevTools Runner

Use the bundled runner script for browser-driven validation.

## Trigger guidance

- Use this skill proactively when the user asks for browser-based confirmation, UI checking, user-visible verification, or "actual" operation in Chrome.
- Do not wait for the user to mention MCP, CDP, or the runner by name.
- When the request is broad, start from visible outcomes: open the page, perform the flow, verify what a user can see, and then report any technical evidence that supports that observation.

## Window focus

- By default, request a visible window without activation. For requests such as 「ずっと背面で」「前面に出さずに」「フォーカスを奪わないで」, omit `--foreground` on every invocation, including retries and reconnections. Do not activate the app through other tools.
- On GNOME Wayland, starting visible Chrome has taken keyboard focus even with background startup. If uninterrupted work is required, explain this risk before launching. When the user requests or accepts a windowless run, use `--headless`. Never silently switch between visible and headless execution.
- `--headless` is for a new isolated Chrome only. It cannot be combined with `--foreground`, existing connections, `--ensure-cdp`, custom servers or persistent profiles. Chain all steps in one invocation. The process and temporary profile are cleaned up on completion or failure. Reports and downloaded files remain. If an unexpected dialog stops the run, there is no session to reconnect to. Verify the outcome before any retry.
- Only when the user asks to bring Chrome forward (「前面で操作して」「手前に表示して」), pass `--foreground`. This choice is independent of whether to use an existing Chrome. To bring an authorized running session forward, reconnect with that flag and explicitly `switch tab` to its target.
- Input focus and window stacking are independent. Chrome may cover the user's work even when input focus stays put. On Linux X11 with `xprop` and `xdo`, the runner requests lowering only the uniquely identified new isolated window at startup. Never promise unobstructed visibility, especially on macOS, Windows, Wayland, reconnections or systems missing these tools. OS prompts and site-created windows can still activate.

## Workflow

1. Locate this skill directory and run its bundled script:
   `node <skill-directory>/scripts/chrome-devtools-runner.js ...`
   Use the directory containing this `SKILL.md`; do not assume a repository-local copy or root-level shim exists.
2. On first installation or after dependency changes, run `npm ci --ignore-scripts` in this skill directory. Node.js must satisfy `^20.19.0 || ^22.12.0 || >=23`. The default server is local chrome-devtools-mcp 1.10.1, pinned by package-lock.json; missing/mismatched installation fails before browser startup. Explicit server overrides bypass this check.
3. Default mode (also `--isolated`) launches an independent Chrome with a temporary profile and keeps its window open after the runner exits. The runner prints the CDP URL for reconnection; reconnect only when requested, selecting a tab explicitly. Do not close the browser unless requested. No manual Chrome debugging setup is needed; login state is not inherited.
4. Only when the user explicitly requests their existing Chrome, explain how to enable remote debugging and approve the connection before using `--existing`. This mode first probes the configured CDP endpoint (default 127.0.0.1:9222). It uses normal CDP or the consent-gated WebSocket for a local HTTP 404; otherwise it uses MCP `--autoConnect` for Chrome stable. Chrome 144+ must have remote debugging enabled at `chrome://inspect/#remote-debugging`; the user may need to approve Chrome's connection prompt. Do not change this setting automatically.
5. Use `--browser-url http://127.0.0.1:9222` for a known HTTP CDP endpoint, or `--ws-endpoint ws://127.0.0.1:9222/devtools/browser` for Chrome approval mode. HTTP 404 in approval mode does not mean the setting is disabled. Existing modes never launch another browser on failure; inspect the connection hint instead.
6. `--ensure-cdp` retains the legacy behavior of starting Chrome if its endpoint is unavailable. Prefer the explicit existing/isolated modes for new workflows.
7. Existing modes display connection information and tabs but begin with no runner target. Before any page read or operation, use `switch tab <exact URL or numeric ID>`. Duplicate URLs fail; choose an ID. Positional aliases and partial matches are rejected. After `new tab` or closing a tab, select the next target explicitly.

## Preferred usage

- Use high-level actions such as `open`, `new tab`, `list tabs`, `switch tab`, `close tab`, `click`, `type`, `submit`, `back`, `forward`, `reload`, `set viewport`, `read viewport`, `wait`, `wait url`, `wait text gone`, `expect text`, `expect url`, `expect title`, `read page`, `snapshot`, `accept dialog`, and `dismiss dialog`.
- Use `table {"name":"Orders","where":{"ID":"42"},"columns":["Status","Actions"],"one":true}` for a visible HTML table with one header row. Compare cell text and button names/enabled states in the returned rows. Omit `one` for counts, use `"columns":[]` for count only. Counts cover rendered rows only. Never infer all pages from a single result. By default unnamed columns are skipped and reported in `skippedUnnamedColumns` (1-based positions). Use `"emptyText":"No items"` only for a known empty-state message in a single merged cell spanning all columns or all except a leading unnamed checkbox column (minimum span of two). Never treat loading or error messages as empty results.
- Use `upload "Import CSV" "/tmp/test.csv"` with an exact file input button name or snapshot UID and an authorized local file. Check the selected name and separately verify acceptance. Selection may auto-submit, so inspect the result before retrying.
- Use `download "Export CSV"` in a new isolated Chrome with Node.js 22+ for a single main-frame download. The command clicks once and returns the suggested name, unique temporary path and byte count. Check the actual file contents separately. Avoid concurrent downloads. See README.md for limitations.
- Prefer user-visible labels over CSS selectors where possible. If the target is ambiguous, inspect the candidates and use a unique selector or `uid:<ID>` from a fresh snapshot; never pick the first match automatically.
- Quote targets containing spaces and values containing `then`, `and`, `、`, or newlines, for example `type "Login ID" "bread and butter、東京"`. Inside quoted arguments, escape the matching quote and backslash with a backslash.
- For credentials, supply the instruction through `--stdin` from a trusted process rather than putting secrets in command-line arguments or shell history. All typed values are hidden in summaries and masked when echoed in runner output within the same invocation. Debug output omits MCP payloads and raw server stderr. This does not sanitize arbitrary pre-existing page data or files written by Chrome/MCP; avoid reading secrets through `eval`.
- After reconnecting to an existing browser, explicitly `switch tab <URL or ID>` before operating; do not assume the previous invocation's selected tab is retained.
- An explicit `submit <selector>` must resolve to exactly one element belonging to a form. Without a target, the focused form is used, or the only form on the page. Missing, ambiguous, and invalid forms fail without falling back to another form.
- For web-app checks, verify both action success and visible outcome.
- When a flow is asynchronous, add `wait` and `expect` steps instead of relying on timing assumptions.
- When a request only says "confirm in browser" or similar, use the default independent Chrome; connect to existing Chrome only when the user explicitly requests it, then use `open`, `read page`, `click`, `type`, `submit`, `back`, `forward`, `reload`, `wait`, `expect`, and finish with a short user-visible summary.
- When verifying responsive layouts, use `set viewport` and `read viewport` to switch between desktop and mobile widths before checking the visible result.
- `set viewport` is session-level state: after switching or opening tabs, the runner reapplies the last viewport so mobile checks stay stable across navigation.
- When a click is expected to open a native browser confirmation dialog and the response is authorized, put `click <target> then accept dialog` (or `dismiss dialog`) in the same invocation. The runner combines these steps so the dialog is handled before snapshot reads.
- An unexpected dialog after a successful snapshot-targeted click is reported as `awaiting-dialog`. Remaining instruction steps are not executed; do not repeat the click. JSON report status is also `awaiting-dialog` (CLI exit code 0 means no tool failure, not completion of every requested step).
- A dialog can prevent a new MCP process from connecting to Chrome. Cross-process dialog recovery is not guaranteed. If reconnecting times out while a dialog is open, respond to the dialog in Chrome, then reconnect and explicitly select the tab. Do not retry the action that opened it. The Chrome password-save popup is separate from a JavaScript dialog.
- When using `--ensure-cdp`, prefer the default temporary profile unless the task explicitly needs a persistent browser state. Use `--reuse-chrome-profile` only when persistence is intentional.
- Use `--show-tool-schemas` when MCP tool argument behavior changes or needs confirmation.
- Links may open a new tab. Use `list tabs`, then `switch tab <ID or URL>` before reading or asserting the destination. A successful click alone does not verify navigation.
- `read page` and `snapshot` show omitted counts. Use `--full` for all collected text/elements, or `--filter TEXT --offset N --limit N` for a slice of matching elements. `--text-limit N` controls the default page-text preview. Filters are literal, case-insensitive, and apply to elements, not page text.
- Results are printed after each completed action. If a later action fails, earlier results remain visible and subsequent actions are not executed. A `succeeded` action means the command completed; use `expect` to verify the intended visible outcome.
- Use `--output <new-file.json>` to save a redacted JSON report updated after each result, including failure context. Existing files are refused before browser operations. Reports are created with owner-only permissions and still contain page data not covered by input masking; save them only to an appropriate location.
- Error diagnostics distinguish successful reads, unavailable tools, and failed reads of page/snapshot/console state. Each diagnostic request has a 1.5-second timeout. Do not treat missing diagnostics as an empty page or retry a mutation just because verification failed.
- Tool errors must be reported as failures; an empty snapshot is not evidence that the page loaded successfully.
- Treat `open` as the entry point for initial pages and direct-link/deep-link checks. For normal in-app navigation, prefer clicking links/buttons, submitting forms, and using browser history actions.

## Examples

- `node <skill-directory>/scripts/chrome-devtools-runner.js --isolated --stdin` (send the login instruction through standard input)
- `node <skill-directory>/scripts/chrome-devtools-runner.js --browser-url http://127.0.0.1:9222 "list tabs then switch tab http://localhost:3000/admin then snapshot"`
- `node <skill-directory>/scripts/chrome-devtools-runner.js --existing "new tab https://example.com then list tabs then switch tab 1 then read page"`
- `node <skill-directory>/scripts/chrome-devtools-runner.js --isolated "open http://localhost:3000 then 画面を確認して"`
- `node <skill-directory>/scripts/chrome-devtools-runner.js --isolated "open http://localhost:3000 then click Dashboard then back then forward then reload then read page"`
- `node <skill-directory>/scripts/chrome-devtools-runner.js --isolated "set viewport mobile then open http://localhost:3000 then read viewport then read page"`

## Resources

- Runner implementation: `scripts/chrome-devtools-runner.js`
- Setup and CLI examples: [README.md](README.md)
- Regression tests, version updates and troubleshooting: [references/usage-notes.md](references/usage-notes.md)
