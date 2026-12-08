# Whiteboard

A whiteboard app for jotting down notes in colored markers, with each user's boards saved to the cloud.

**[Try the demo](https://vs-valiance-studios-dev-whiteboard.web.app/demo)**: no account needed. Demo boards are saved in your browser only.

![The board collection in demo mode, showing three sample boards written in several marker colors](docs/screenshots/boards.png)

## Features

- **Marker colors**: write in black, blue, red, green, purple or orange, picked from a marker tray, or in any color with the RGB marker, which remembers your color.
- **Sketching**: switch the tray to Sketch to draw over the writing with a mouse, finger or pen, with pen pressure, an eraser, and undo and redo. Sketches stay on the words they mark on any screen.
- **Full screen**: give the board and marker tray the whole screen.
- **Auto-save**: changes save as you write, with a save status on the board.
- **Board collection**: a searchable, sortable grid of your boards, with previews of what is written on each. Rename and delete from the grid or the board.
- **Light and dark themes**: follows the system setting until you pick one.
- **Demo mode**: try the app without signing in, from the login page or the `/demo` link. New visitors start with sample boards.

## Engineering Highlights

- **Owner-only Firestore security rules**, covered by their own test suite against the Firestore emulator. Rules also cap board size and limit how often one board can be written.
- **Access by allowlist**: Google sign-in only opens the app for allowlisted accounts. Anyone else is signed back out, and their request is recorded for the owner.
- **App Check** (reCAPTCHA Enterprise), enforced for Firestore and Authentication, so requests from outside the real app are turned away.
- **Swappable storage**: the views work against a `BoardRepository` interface, with a Firestore implementation for Google accounts and a `localStorage` one for demo mode. One factory picks between them per session.
- **Three test suites**: Vitest unit tests, emulator tests for the security rules and repositories, and Playwright end-to-end tests that sign in through the Auth emulator.

## Tech Stack

- Vue 3 (Options API) and TypeScript
- Vuetify, Vue Router and Pinia
- Tiptap, for the board's editor
- Firebase: Authentication, Cloud Firestore, App Check and Hosting
- Vite+ (Vite, Vitest, Oxlint and Oxfmt), Playwright, and ESLint for Vue templates

## Running Locally

Requires [nvm](https://github.com/nvm-sh/nvm) and Java 21 or later (for the Firestore emulator).

```sh
nvm install
nvm use
npm ci
npx playwright install chromium   # only needed for the end-to-end tests

npm run emulators   # in one terminal: starts the Firebase emulators and seeds an allowlisted Dev User
npm run dev         # in another: serves the app at http://localhost:5173
```

The app runs against the Firebase Local Emulator Suite, so no real Firebase project is needed. Sign in as the seeded Dev User, or use demo mode.

To run locally against the hosted Firebase project instead, use `npm run dev:staging` (config in `.env.staging`). It needs an App Check debug token in a gitignored `.env.staging.local`; see "Debug Token" in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#debug-token).

| Command | What it does |
| --- | --- |
| `npm run check` | Checks formatting and lints the project |
| `npm run fmt` | Formats the project |
| `npm run type-check` | Type-checks the project |
| `npm run test:unit` | Runs the unit tests |
| `npm run test:emulator` | Runs the security rules and repository tests against the emulators |
| `npm run test:e2e` | Runs the Playwright end-to-end tests against the emulators |

## Learn More

- [ARCHITECTURE.md](ARCHITECTURE.md): the design, with diagrams, covering the layers, sign-in, data model, security, saving and demo mode.
- [docs/UI.md](docs/UI.md): what each page does and how it looks.
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): setup, env files, testing and known quirks.
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): releasing, deploying, and setting up App Check.
