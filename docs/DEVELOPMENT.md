# Development Guide

Setting up a machine, running the app, testing, and known quirks. The diagram under "Environments and Delivery" in [ARCHITECTURE.md](../ARCHITECTURE.md#environments-and-delivery) shows which command talks to which backend.

## Setup

- Requires Java 25+, for the Firestore emulator in `firebase-tools` 16 (a dev dependency).
- New machine: `nvm install 26` and `nvm use 26` (nvm-windows does not read `.nvmrc`), `npm ci`, then `npx playwright install chromium`. The first emulator run downloads the emulator binaries.

## Running Locally

- Development runs against the **Firebase Local Emulator Suite** (Auth + Firestore) using the `demo-whiteboard-app` project ID. The `demo-` prefix guarantees no real Firebase resources are touched.
- `VITE_USE_FIREBASE_EMULATORS=true` (in `.env.development`) connects the SDK to the emulators.
- Run `npm run emulators` in one terminal and `npm run dev` in another. Emulator UI: http://127.0.0.1:4000. Stop the emulators with Ctrl+C.
- `npm run dev:staging` runs the dev server against the hosted dev project instead (`.env.staging`), with real Google sign-in and the real allowlist. It needs an App Check debug token in `.env.staging.local` (see "Debug Token" in [DEPLOYMENT.md](DEPLOYMENT.md#debug-token)).

### Seed Data

`npm run emulators` seeds the emulators on every start (`scripts/seed-emulators.ts`, since emulator data is not kept between runs) with **Dev User (`dev@example.com`)**, a verified Google account that is on the allowlist and has a profile photo (`PLACEHOLDER_PHOTO_URL`, a data URL of `scripts/assets/placeholder-photo.svg`, so it loads offline and never ships with the app). Pick it under "Choose an account" in the sign-in popup.

- A real Google account cannot sign in locally, since sign-in goes through the Auth emulator. To see the initial instead of a photo, add an account in the popup and leave "Profile photo URL" empty.
- The rules are not relaxed for local work: the account is allowlisted just as one would be in production, so local development runs against the deployed rules.
- To try another account, add `allowedUsers/<lowercase email>` (no fields) in the Emulator UI's Firestore tab on the `vue-whiteboard-app` database; a new account without an entry shows the "no access" message.

### Emulator Scripts

- `scripts/emulator-admin.ts` holds the admin helpers the seed and the E2E tests share (`allowEmail`, `createGoogleAccount`). They call the emulators' REST APIs with the `Bearer owner` admin token, take the project, database and ports from `.env.development` and `firebase.json`, and refuse to run against a project id without the `demo-` prefix.
- `scripts/with-emulators.ts` starts the emulators, runs a command and stops them. `npm run test:emulator`, `npm run test:e2e` and `npm run emulators` all use it, on the same ports, so stop an `npm run emulators` session before running the tests. It replaces `firebase emulators:exec`, which on Windows left the Firestore emulator's Java process running. It stops the whole process tree (`taskkill /T` on Windows, a process-group kill elsewhere) on Ctrl+C, SIGTERM and SIGHUP, which is what closing the terminal or IDE task sends.
- `scripts/stop-emulators.ts` (`npm run emulators:stop`) stops this project's emulators: an `npm run emulators` session in another terminal, or a leftover from a crashed run. **Run it if a test run fails with "port taken".** It finds emulators by command line, since port listings on Windows (`netstat`, `Get-NetTCPConnection`) proved unreliable, then checks that the ports in `firebase.json` (plus the CLI's hub and logging ports) are free by connecting to them. An unrelated server on one of those ports is never stopped; it is reported, and the script exits with an error, so stop that process yourself.

## Environment Files

One file per Vite mode, with no bare `.env` (Vite loads `.env` and `.env.local` in every mode, so real config there would point `npm run dev` and the E2E tests at real Firebase). Vite does not layer modes, so each file holds a complete config.

| File | Committed | Used for |
| --- | --- | --- |
| `.env.development` | Yes | The emulators (`demo-whiteboard-app`): `npm run dev`, the seed, and the E2E tests. Vite's default mode. |
| `.env.staging` | Yes | The app hosted in the dev project (`vs-valiance-studios-dev`): `npm run dev:staging`, `npm run build:staging`, and every deploy. Firebase web config is compiled into the public site, so it is not secret. |
| `.env.production` | Yes | Reserved for a future production project. None exists yet ("staging is production"), so its Firebase config is blank. Only `npm run build` uses this mode, as a bundle check that needs no credentials. |
| `.env.example` | Yes | Template for a new env file. |
| `.env.<mode>.local` | No | Personal, machine-specific overrides of the matching mode, such as the App Check debug token in `.env.staging.local`. |

Never put real secrets in `VITE_` variables; they end up in the bundle.

## Testing

CI (`.github/workflows/ci.yml`) runs all of these, with `npm run check`, `npm run type-check` and `npm run build`, on every pull request and push to `main`; when a run fails, its Playwright report is attached to the run as an artifact. Run them locally before opening a pull request too.

- **Unit tests** (Vitest through `vp test`, jsdom; `npm run test:unit`, configured in `vite.config.ts`): under `tests/unit/`, mirroring `src/`. `tests/unit/editor/` drives a real Tiptap editor in jsdom; jsdom has no `ClipboardEvent`, so the paste test dispatches the transaction ProseMirror's paste handler would.
- `tsconfig.vitest.json` inherits the app's `lib` (ES2022 + DOM). The create-vue template's `"lib": []` relied on `jsdom` types this project does not install, which left code under `src/` without ES2022 or DOM types when type-checked for tests.
- **Emulator tests** (Vitest + `@firebase/rules-unit-testing`, `npm run test:emulator`): run in Node against the Firestore emulator with rules enforced. These run against `(default)` rather than the named database, because `@firebase/rules-unit-testing` cannot target a named one. That is harmless: the suite uploads `firestore.rules` to the emulator itself, so it tests the same rules file that is deployed. Dev and the E2E tests do use the named database, so the `getFirestore(app, id)` path is covered.
  - `tests/rules/`: security rules.
  - `tests/integration/`: repository implementations, which also verifies their queries are allowed by the rules.
- **E2E tests** (Playwright): under `tests/e2e/`, run against a dev server backed by the emulators. Playwright always starts its own, in the `development` mode on port 5174, and never reuses a running one, so a dev server on port 5173 (even `npm run dev:staging`) can stay up during a run. If port 5174 is taken, the run fails at once (`strictPort`) rather than testing whatever is listening there. The server starts with `--bypass-lock`, since `vp dev` otherwise refuses to start a second dev server for the project ("Found another Vite dev process").
  - `tests/e2e/support/auth.ts` signs in through the Auth emulator's Google popup with a unique user per test, so tests are isolated without clearing data. `signIn` first allowlists the user with `allowEmail` from `scripts/emulator-admin.ts`, which bypasses the rules; `submitSignIn` goes through the popup without doing so, for testing denied access. A `TestUser` with a `photoUrl` fills the popup's "Profile photo URL" field (`tests/e2e/app-bar.spec.ts` covers the avatar's photo and initial).
  - The board is a `contenteditable`, not a textarea, so `tests/e2e/support/boards.ts` writes with `writeOnBoard` (select all, then type line by line) and reads lines with `boardLines` (one `<p>` each) and colors with `inkedText(page, ink)`.

## Formatting and Linting

| Command | What it does |
| --- | --- |
| `npm run check` | Formatting and lint together (`vp check`, then ESLint on Vue components), as CI runs them. |
| `npm run fmt` / `fmt:check` | Oxfmt over the whole repository, except Markdown and the vendored skill. |
| `npm run lint` / `lint:fix` | Oxlint over the whole repository, then ESLint on Vue components (`lint:vue` runs only the latter). |

- **Oxfmt** (`fmt` in `vite.config.ts`): single quotes, semicolons, no spaces inside braces, 120 columns, and one attribute per line in templates. Markdown is left as written, since its tables are unpadded by hand.
- **Oxlint** (`lint` in `vite.config.ts`): the `correctness` category of its `eslint`, `oxc`, `typescript` and `unicorn` plugins, type-aware, plus the script rules in `lint-rules.ts` and Vite+'s `prefer-vite-plus-imports`.
- **ESLint** (`eslint.config.js`): Vue components only, because Oxlint reads only a component's `<script>`, and its type-aware rules and `no-unused-vars` skip components. It applies `eslint-plugin-vue`'s `flat/recommended` rules, without the layout ones Oxfmt handles, and holds each script to the same rules as a `.ts` file (typescript-eslint's `recommended` plus `lint-rules.ts`), so a few mistakes are reported by both linters. `typescript-eslint` must come before `eslint-plugin-vue` in `extends`: both set the parser, and Vue's must win, or every component fails to parse. Remove ESLint once Oxlint lints templates and its type-aware rules cover components.
- **Type checking** stays with `vue-tsc`, since Vite+'s own (`typeCheck`) does not check Vue components.

## Dependencies

- **Vite+** (`vite-plus`): the npm scripts use the local copy, so neither CI nor other machines need a global `vp`. `vite` is an alias for `@voidzero-dev/vite-plus-core`, in both `devDependencies` and `overrides`, so plugins that depend on `vite` get the same copy. To upgrade, change `vite-plus` and both aliases together, to the core version that `vite-plus` depends on.
- **TypeScript**: pinned to the 6.x line, because TypeScript 7 (native compiler) does not expose the JS compiler API that `vue-tsc` requires.
- **Security overrides** (`overrides` in `package.json`): four nested packages still ask for a vulnerable `glob` or `minimatch`, and the packages that bring them in have no release that fixes it, so the two are forced past the versions with security advisories. All four run only under Node (tests and the Firebase CLI), never in the browser bundle, and each override was checked against what the parent uses:
  - `glob` ^14.0.9 under `archiver-utils` and `exegesis` (from `firebase-tools`), which only call `glob.sync()`. `firebase-tools` uses the same `glob` version itself.
  - `glob` ^14.0.9 under `js-beautify` (from `@vue/test-utils`), whose command line only calls `globSync()` and `hasMagic()`.
  - `minimatch` ^11.0.22 under `editorconfig` (from `js-beautify`), which only uses `Minimatch` and `escape()`.

  When updating `firebase-tools` or `@vue/test-utils`, check whether the parents have caught up (`npm ls glob minimatch`) and drop overrides that are no longer needed; `npm audit` should stay at 0.

## Known Quirks

- **Auth emulator popup**: on a freshly started Auth emulator, a sign-in popup sometimes ignores its submit button (no request is sent and the popup never closes). The E2E helper `tests/e2e/support/auth.ts` closes a stuck popup and retries. The emulator's form inputs also lack accessible names, so the helper selects them by id.
- **Vuetify and Vite pre-bundling**: `vuetify` is excluded from `optimizeDeps` in `vite.config.ts`. Otherwise, with a cold Vite cache, auto-imported components are discovered as pages load, and Vite re-optimizes and reloads the page mid-session, which breaks in-flight actions and E2E tests.
- **Updating the Modern Web Guidance skill**: `npx skills update modern-web-guidance -p -y` writes the new version to `.agents/skills/` and replaces `.claude/skills/modern-web-guidance` with a link (a junction on Windows) to it, so deleting `.agents` afterwards deletes the skill too. Delete the link itself, copy `.agents/skills/modern-web-guidance` to `.claude/skills/`, then remove `.agents`; `skills-lock.json` records the new commit. The skills.sh audit flags the skill (Snyk E004) because it runs the unpinned `npx modern-web-guidance@latest` for its `search` and `retrieve` commands; the guides are also in the repository and can be read directly instead.
- **Testing from another device** (`--host`, such as an iPad on the local network): the page is served over plain HTTP at the Mac's address, which is not a secure context, so secure-only APIs such as `crypto.randomUUID()` are missing there while they work on `localhost`. Use `createId()` (`src/utils/id.ts`) for ids, and check other new browser APIs for `[SecureContext]` before relying on them.
