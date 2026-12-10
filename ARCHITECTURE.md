# Whiteboard App Architecture

How the app is put together, and the main handoff document between sessions. Current status and what comes next are under [Project Status](#project-status).

## Documentation Map

| Document | Read it for |
| --- | --- |
| [README.md](README.md) | The public introduction for visitors: demo link, features, highlights, quick start. |
| **ARCHITECTURE.md** (this file) | How the system is designed, with diagrams: layers, sessions, data, security, saving, demo mode, delivery, status. |
| [docs/UI.md](docs/UI.md) | What each page does and how it looks: views, app bar, responsive behavior, theming. |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | Machine setup, running locally, env files, tests, linting, known quirks. |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Releasing through CI, deploying by hand, code scanning, and App Check console setup and debug tokens. |

## System Overview

A single-page Vue app with no backend of its own: the browser talks directly to Firebase, and the security rules are what protect the data. Visitors without an account use demo mode, which stores everything in the browser and never touches Firestore.

```mermaid
flowchart LR
    user([Visitor])

    subgraph browser["Browser"]
        spa["Vue single-page app"]
        local[("localStorage<br/>demo boards and profile,<br/>theme, demo marker color")]
    end

    subgraph firebase["Firebase project vs-valiance-studios-dev (shared)"]
        hosting["Hosting<br/>site vs-valiance-studios-dev-whiteboard"]
        auth["Authentication<br/>Google sign-in"]
        firestore[("Firestore<br/>named database vue-whiteboard-app")]
        appcheck["App Check"]
    end

    recaptcha["reCAPTCHA Enterprise"]

    user --> spa
    hosting -- "serves the bundle" --> spa
    spa -- "demo session" --> local
    spa -- "Google session: sign-in" --> auth
    spa -- "Google session: boards, settings,<br/>allowlist, access requests" --> firestore
    spa -- "attests the browser" --> recaptcha
    spa -- "exchanges the attestation<br/>for a token" --> appcheck
    appcheck -. "enforced for" .-> auth
    appcheck -. "enforced for" .-> firestore
```

### Tech Stack

- Vue 3 (Options API) + TypeScript
- Vuetify 4 (UI component library)
- Vue Router 5 (multi-view navigation)
- Tiptap 3 (the board's rich-text editor, used only for marker colors)
- perfect-freehand (MIT), which turns sketch strokes into pressure-shaped marker lines
- Caveat Brush (`@fontsource/caveat-brush`, SIL Open Font License), the bundled marker font
- Pinia 4 (state management, using Options-style stores)
- Firebase Authentication (Google sign-in), Firestore (cloud database), App Check and Hosting
- Vite+ (`vite-plus`, build tooling): Vite, Vitest, Oxlint and Oxfmt in one config. A single app, with no monorepo or workspace, since no backend services are planned
- Vitest + Vue Test Utils (unit testing), Playwright (end-to-end testing), Oxfmt (formatting), Oxlint (linting), and ESLint 10 for Vue components only
- GitHub Actions (checks and releases), CodeQL default setup (code scanning)

### Diagram Index

Every diagram in this file, and what it depends on. A change to these sources updates the matching diagram in the same pull request.

| Diagram | Section | Update it when these change |
| --- | --- | --- |
| System context | [System Overview](#system-overview) | Firebase services, external services, `src/firebase/` |
| Application layers | [Application Layers](#application-layers) | Dependencies between folders under `src/`, new top-level folders |
| Route guard | [Routing](#routing) | `src/router/guards.ts`, `src/router/routes.ts` |
| Board transition | [Opening a Board](#opening-a-board) | `src/router/boardTransition.ts`, the transition styles in `src/styles/main.scss`, `BoardView`'s leave guard |
| Sign-in sequence | [Sign-In and the Access Check](#sign-in-and-the-access-check) | `src/stores/auth.ts`, `src/firebase/access.ts`, `src/views/LoginView.vue` |
| Session states | [Session Lifecycle](#session-lifecycle) | `src/stores/auth.ts`, `src/demo/DemoProfileStorage.ts`, `src/types/session.ts` |
| Repository classes | [Data Access](#data-access) | `src/repositories/`, the data actions in `src/stores/boards.ts` and `src/stores/settings.ts` |
| Firestore entities | [Data Model](#data-model) | `src/repositories/FirestoreBoardRepository.ts`, `src/repositories/FirestoreSketchRepository.ts`, `src/repositories/FirestoreUserSettingsRepository.ts`, `src/firebase/access.ts`, `firestore.rules` |
| Request checks | [Security](#security) | `firestore.rules`, `src/firebase/appCheck.ts`, App Check enforcement |
| Writing conversions | [Board Editing and Saving](#board-editing-and-saving) | `src/editor/`, `src/utils/inks.ts`, `src/types/board.ts` |
| Save sequence | [Board Editing and Saving](#board-editing-and-saving) | `src/views/BoardView.vue`, `src/components/WhiteboardSheet.vue`, `saveBoardWriting` |
| Sketched layout | [Sketching](#sketching) | The layout styles in `src/components/WhiteboardSheet.vue`, `BOARD_SURFACE_WIDTH`, `src/components/SketchLayer.vue` |
| Sketch input | [Sketching](#sketching) | `src/components/SketchLayer.vue`, `src/sketch/`, `src/components/MarkerTray.vue` |
| Stroke saving | [Sketching](#sketching) | `onSketch`, `onStroking` and the stroke queue in `src/views/BoardView.vue`, the `stroking` event in `src/components/SketchLayer.vue`, `SketchRepository`, `src/stores/boards.ts` |
| Commands and backends | [Environments and Delivery](#environments-and-delivery) | `package.json` scripts, `.env.*`, `playwright.config.ts`, `vite.config.ts` (`test`), `vitest.emulator.config.ts`, `scripts/with-emulators.ts` |
| Deploy pipeline | [Environments and Delivery](#environments-and-delivery) | `.github/workflows/`, the deploy service account and identity pool, `firebase.json`, `.firebaserc`, deploy scripts, `scripts/check-firebase-config.ts` |

## Application Layers

Dependencies point one way, from the views down to storage. Views and `App.vue` use the stores; components below them only take props and emit events, so they know nothing of storage or sessions. Only `src/firebase/`, `src/repositories/` and the auth store import Firebase, and Tiptap stays inside `WhiteboardSheet` and `src/editor/`. `App.vue` knows nothing of what a page shows in the app bar: it offers an empty slot (`src/constants/appBar.ts`) that the page teleports its own controls into, so their state stays with the page.

```mermaid
flowchart TD
    main["main.ts<br/>creates the app, Pinia, router, Vuetify"]
    app["App.vue<br/>app bar, router-view"]
    router["router/<br/>routes, sessionGuard"]
    views["views/<br/>Login, BoardCollection, Board"]
    components["components/<br/>sheet, tray, cards, dialogs"]
    editor["editor/<br/>Tiptap extensions and conversion"]
    sketch["sketch/<br/>sketch history, touch panning"]
    authStore["stores/auth<br/>session, access check, demo entry"]
    boardsStore["stores/boards<br/>loaded boards, search, sort"]
    settingsStore["stores/settings<br/>theme, RGB marker color"]
    repos["repositories/<br/>board, sketch and settings storage,<br/>one factory for each"]
    demo["demo/<br/>profile storage, sample boards"]
    fb["firebase/<br/>app, auth, db, App Check, access"]
    shared["types/, constants/, utils/, theme/<br/>shared by every layer"]

    main --> app
    main --> router
    app --> authStore
    app --> boardsStore
    app --> settingsStore
    router --> views
    router --> authStore
    views --> components
    views --> authStore
    views --> boardsStore
    views --> settingsStore
    components --> editor
    components --> sketch
    boardsStore --> authStore
    boardsStore --> repos
    settingsStore --> authStore
    settingsStore --> repos
    authStore --> demo
    authStore --> fb
    authStore -- "clearDemoBoards" --> repos
    repos --> demo
    repos --> fb
```

## Sessions and Routing

### Routing

`sessionGuard` (`src/router/guards.ts`) runs before every navigation, and waits for the auth store's `init()` so it never decides before Firebase has reported the initial auth state.

| Path | Meta | Behavior |
| --- | --- | --- |
| `/` | | Redirects to `/boards`. |
| `/login` | `guestOnly` | The login page. Someone with a session goes to `/boards`. |
| `/demo` | `startsDemo` | Never renders: starts demo mode if there is no session, then redirects to `/boards`. It names `LoginView` only because a record needs a component. |
| `/boards` | `requiresAuth` | The board collection. |
| `/boards/:id` | `requiresAuth` | A single board. |
| anything else | | Redirects to `/boards`. |

```mermaid
flowchart TD
    nav["Any navigation"] --> init["await authStore.init()"]
    init --> needsAuth{"requiresAuth,<br/>and no session?"}
    needsAuth -- yes --> login["Go to /login?redirect=requested path"]
    needsAuth -- no --> demoRoute{"startsDemo?"}
    demoRoute -- yes --> hasSession{"Has a session?"}
    hasSession -- no --> guest["enterDemoAsGuest()"]
    guest --> boards["Go to /boards"]
    hasSession -- yes --> boards
    demoRoute -- no --> guestOnly{"guestOnly,<br/>and has a session?"}
    guestOnly -- yes --> boards
    guestOnly -- no --> proceed["Continue to the route"]
```

After sign-in, `LoginView` returns to the `redirect` path, accepting only in-app paths (starting with `/` but not `//`) to avoid open redirects.

### Opening a Board

Opening a board from its card morphs the card's preview into the board's sheet, and going back morphs the sheet into the card, with the View Transitions API (`installBoardTransition`, `src/router/boardTransition.ts`). It runs in a `beforeResolve` hook, after `BoardView`'s leave guard has saved the writing, and only for navigations between `/boards` and `/boards/:id`. The two elements share the `view-transition-name` `board`, and only during the transition, so there is never more than one element with it. The rest of the page swaps at once (`src/styles/main.scss`). The sheet appears only once the board has loaded, so the transition waits up to a second for it, with the old page frozen; a slower load goes ahead without the morph.

Without the API, with reduced motion, or after a back swipe the browser animated itself (`PopStateEvent.hasUAVisualTransition`, as Safari does), the route changes as before. Either way, returning to the collection focuses the board's card link, as the link or back button that had focus is gone. Opening a board leaves focus to its editor, which takes it as it mounts.

```mermaid
sequenceDiagram
    participant Router
    participant Hook as installBoardTransition
    participant Doc as document
    participant Views as Vue views
    Router->>Hook: beforeResolve(to, from)
    Hook->>Hook: boardTransitionPair(to, from)
    alt no API, reduced motion or browser-animated back
        Hook-->>Router: continue
        Hook->>Doc: focus the card link (going back)
    else animate
        Hook->>Doc: name the leaving element "board"
        Hook->>Doc: startViewTransition(update)
        Doc->>Doc: capture the old state
        Doc->>Hook: update()
        Hook->>Doc: clear the leaving element's name
        Hook-->>Router: continue
        Router->>Views: render the new route
        Hook->>Doc: wait up to 1 s for the entering element
        Hook->>Doc: name it "board"
        Doc->>Doc: capture the new state and morph the pair
        Doc-->>Hook: finished
        Hook->>Doc: clear the name, focus the card link (going back)
    end
```

### Sign-In and the Access Check

Signing in with Google is open to anyone, so a session only starts once the account passes the allowlist. Firebase reports a sign-in both to the popup's caller and to the `onAuthStateChanged` listener; both go through `startSession`, and the access check is shared per uid (`checkAccess`), so the allowlist is read and a denial recorded only once. A page load with a remembered account takes the same path from the listener.

```mermaid
sequenceDiagram
    actor User
    participant Login as LoginView
    participant Store as auth store
    participant Auth as Firebase Auth
    participant FS as Firestore

    User->>Login: Sign in with Google
    Login->>Store: signInWithGoogle()
    Store->>Auth: signInWithPopup()
    Auth-->>Store: Firebase user
    Store->>Store: startSession(user)
    Store->>FS: get allowedUsers/lowercase email
    Note over Store,FS: Skipped, counting as no access, without a verified email

    alt Entry exists
        FS-->>Store: Found
        Store->>Store: Set user (kind google)
        Store-->>Login: true
        Login->>User: Go to the redirect path or /boards
    else No entry
        FS-->>Store: Missing
        Store->>FS: set accessRequests/uid (best-effort)
        Store->>Store: Set deniedUser and accessRequested
        Store->>Auth: signOut()
        Store-->>Login: false
        Login->>User: Say which account has no access
    end
```

### Session Lifecycle

`SessionUser.kind` is `'google'` or `'demo'`, and the rest of the app reads a session without caring which. `App.vue` resets the boards store on sign-out, so one session's boards never flash for the next.

```mermaid
stateDiagram-v2
    [*] --> Resolving: first navigation calls init()
    Resolving --> Demo: saved demo profile is active
    Resolving --> Google: Firebase user passes the access check
    Resolving --> NoSession: no Firebase user and no active profile
    NoSession --> Google: Google sign-in passes the access check
    NoSession --> NoSession: Google sign-in denied
    NoSession --> Demo: Demo Mode button or /demo link
    Google --> NoSession: sign out
    Demo --> NoSession: sign out keeps the name and boards
```

## Data

### Data Access

Components never call Firestore directly.

```mermaid
classDiagram
    class BoardRepository {
        <<interface>>
        +list() Board[]
        +get(id) Board or null
        +create(input) string
        +update(id, changes)
        +rename(id, title)
        +delete(id)
    }
    class FirestoreBoardRepository {
        +constructor(db, uid)
    }
    class LocalStorageBoardRepository {
        +constructor(storage, uid, seedBoards)
    }
    class createBoardRepository {
        <<factory>>
        +createBoardRepository(session) BoardRepository
    }
    class SketchRepository {
        <<interface>>
        +list(boardId) Stroke[]
        +add(boardId, stroke)
        +remove(boardId, strokeId)
    }
    class FirestoreSketchRepository {
        +constructor(db, uid)
    }
    class LocalStorageSketchRepository {
        +constructor(storage)
    }
    class createSketchRepository {
        <<factory>>
        +createSketchRepository(session) SketchRepository
    }
    class useBoardsStore {
        <<Pinia store>>
        +boards
        +searchTerm
        +sort
        +visibleBoards
        +load()
        +getBoard(id)
        +createBoard(input)
        +saveBoardWriting(id, changes)
        +renameBoard(id, title)
        +deleteBoard(id)
        +getStrokes(boardId)
        +addStroke(boardId, stroke)
        +removeStroke(boardId, strokeId)
    }

    BoardRepository <|.. FirestoreBoardRepository
    BoardRepository <|.. LocalStorageBoardRepository
    createBoardRepository ..> FirestoreBoardRepository: Google session
    createBoardRepository ..> LocalStorageBoardRepository: demo session
    useBoardsStore ..> createBoardRepository: one per call
    SketchRepository <|.. FirestoreSketchRepository
    SketchRepository <|.. LocalStorageSketchRepository
    createSketchRepository ..> FirestoreSketchRepository: Google session
    createSketchRepository ..> LocalStorageSketchRepository: demo session
    useBoardsStore ..> createSketchRepository: one per call
```

Settings follow the same pattern, with one difference: there is also a browser implementation for having no session at all, since the theme toggle is on the login page too.

```mermaid
classDiagram
    class UserSettingsRepository {
        <<interface>>
        +load() UserSettings
        +save(changes)
    }
    class FirestoreUserSettingsRepository {
        +constructor(db, uid)
    }
    class LocalStorageUserSettingsRepository {
        +constructor(storage)
    }
    class createUserSettingsRepository {
        <<factory>>
        +createUserSettingsRepository(session or null) UserSettingsRepository
    }
    class useSettingsStore {
        <<Pinia store>>
        +themeChoice
        +customMarkerColor
        +load()
        +setThemeChoice(choice)
        +setCustomMarkerColor(color)
    }

    UserSettingsRepository <|.. FirestoreUserSettingsRepository
    UserSettingsRepository <|.. LocalStorageUserSettingsRepository
    createUserSettingsRepository ..> FirestoreUserSettingsRepository: Google session
    createUserSettingsRepository ..> LocalStorageUserSettingsRepository: demo or no session
    useSettingsStore ..> createUserSettingsRepository: one per call
```

- **`BoardRepository`** (`src/repositories/BoardRepository.ts`): storage interface scoped to one user, so callers never pass an owner. `get` returns `null` for a missing board or another user's board; unlike it, the writes reject for a missing or someone else's board, so the view can report the failure. `rename` trims the title and re-stamps `updatedAt`; a Firestore rename is an ordinary update, so the rules check the title and the write interval as for any update.
- **`FirestoreBoardRepository`**: maps Firestore documents to the domain `Board` and applies the owner filter required by the rules.
- **`LocalStorageBoardRepository`**: demo mode's implementation (see [Demo Mode](#demo-mode)).
- **`SketchRepository`**: a board's strokes, with the same per-session pattern (`createSketchRepository`). Strokes are only listed, added and removed. `FirestoreBoardRepository.delete` deletes a board's strokes first, and `LocalStorageBoardRepository.delete` its demo strokes, so none are left under a missing board.
- **`createBoardRepository(session)`** (`src/repositories/index.ts`): the single place that picks an implementation for a session. Callers build a repository per use instead of keeping one, so it always matches the current session and no cache has to be invalidated on sign-in or sign-out. Implementations must therefore be **cheap to construct and hold no state between calls**: `FirestoreBoardRepository` is just a uid alongside the shared `db` singleton, and `LocalStorageBoardRepository` reads and writes `localStorage` on each call rather than caching boards in a field.
- **`useBoardsStore`** (Pinia): holds all loaded boards, the search term, the sort (`BoardSort`, kept only in memory, so a reload restores the default), and loading/error state; the `visibleBoards` getter applies the search, then the sort through `sortBoards` (`src/utils/boardSort.ts`): by title, created date or last updated, ascending or descending, defaulting to the most recently updated first, with ties ordered by title. It obtains a repository for the current session per call and discards a load that finishes after the session changed. `renameBoard` and `deleteBoard` update the loaded list only after the repository succeeds; `renameBoard` also re-stamps the loaded board's `updatedAt` with the local time, so it moves to the front. `saveBoardWriting(id, writing)`, `renameBoard` and `deleteBoard` let errors propagate, because the views own the save status and dialogs rather than the store.
- **`useSettingsStore`** (Pinia): the theme choice and the RGB marker's color. `App.vue` calls `load()` whenever the session changes, and applies `themeChoice` to Vuetify. A failed load or save is only logged: a preference still applies for this visit. A session with no saved theme keeps the current one, and with no saved color goes back to the default. A load does not overwrite a choice made while it ran, and is discarded if the session changed.
- **The theme is always kept in this browser too** (`whiteboard.theme`), whatever the session, because it is needed before the first render, when no session is known yet. So a signed-in user sees their last theme on this device at once, and a theme saved from another device arrives when the settings load. The RGB marker's color is not copied to the browser for Google sessions, so a demo visitor in the same browser never inherits it.

### Data Model

Data lives in the **named** Firestore database `vue-whiteboard-app`, not the project's `(default)` database, because the Firebase project is shared with other Valiance Studios apps. The id comes from `VITE_FIREBASE_DATABASE_ID`; empty means `(default)`.

Firestore has no references or joins, so the lines below are conventions the rules enforce.

```mermaid
erDiagram
    AUTH_USER ||--o{ boards : "createdAt.uid is the owner"
    AUTH_USER ||--o| accessRequests : "document id is the uid"
    AUTH_USER |o..o| allowedUsers : "document id is the lowercase email"
    AUTH_USER ||--o| userSettings : "document id is the uid"
    boards ||--o{ strokes : "subcollection, ownerUid is the owner"

    AUTH_USER {
        string uid PK
        string email
        boolean emailVerified
    }
    boards {
        string id PK "auto-generated"
        string title "trimmed, 1-100 characters"
        string titleSearchable "lowercase title"
        string content "plain text, lines split by newline"
        string inks "optional, runs such as blue:24,#d81b60:7"
        boolean hasSketches "optional, missing means false"
        AuditStamp createdAt "uid and time"
        AuditStamp updatedAt "uid and time"
    }
    strokes {
        string id PK "client-made UUID"
        string ownerUid
        string ink "named marker or lowercase #rrggbb"
        boolean pen "drawn with a pen"
        string points "delta-encoded integers"
        int drawnAt "epoch ms, orders the strokes"
    }
    userSettings {
        string id PK "uid"
        string themeChoice "optional, light or dark"
        string customMarkerColor "optional, lowercase #rrggbb"
    }
    allowedUsers {
        string id PK "lowercase email, no fields"
    }
    accessRequests {
        string id PK "uid"
        string email
        string displayName "nullable"
        timestamp requestedAt
    }
```

**`boards`**

- `inks` holds the marker color of every character in `content`, as runs (`encodeInks`/`decodeInks` in `src/utils/inks.ts`). Boards without it, or with runs that do not fit `content`, read as the default ink (blue) for the uncovered text rather than failing. A line break takes the ink of the text before it.
- An ink is a named marker or, for the RGB marker, the lowercase hex color it had when the text was written, so changing the marker later leaves earlier writing as it was. `isMarkerInk` checks stored inks before they reach a `style` attribute.
- `hasSketches` says whether the board has strokes, so its collection card can show a sketch icon without reading them.
- `AuditStamp` is `{ uid: string; time: Timestamp }`: who made the change and when.

**`strokes`** (`boards/{boardId}/strokes/{strokeId}`): one document per sketch stroke. Strokes are only created and deleted, never edited; undoing an erase creates the same stroke again. They aren't kept in the board document, which would approach Firestore's 1 MiB limit, make every autosave rewrite every stroke, and make the collection page download every drawing.

- `points`: the stroke's `[x, y, pressure]` points in sketch units (see [Sketching](#sketching)), encoded by `encodePoints` (`src/utils/strokes.ts`): rounded to half a unit and 1% pressure, each point after the first as a difference from the previous, comma-separated. A typical stroke is well under a kilobyte.
- `drawnAt` orders the strokes, later on top. Listing sorts client-side, so no composite index is needed.
- `ownerUid` lets the rules check reads and deletes without reading the board.

**`userSettings`**: one document per user, created on their first change of a setting, holding only the settings they have chosen (`UserSettings` in `src/types/settings.ts`). Saves merge a single field. Demo sessions keep the same settings in `localStorage` instead (`whiteboard.theme`, `whiteboard.customMarkerColor`).

**`allowedUsers`**: the accounts allowed to use Firestore. It is managed by hand in the Firebase console (no client can write to it), and `hasFirestoreAccess` in `src/firebase/access.ts` reads the signed-in user's own entry.

**`accessRequests`**: denied sign-ins, so the owner can see who is waiting for access without comparing the Authentication users list with the allowlist. There is one document per account, overwritten with each attempt (Authentication > Users still shows when the account first appeared). Review it in the Firebase console; to grant access, add the email to `allowedUsers` as usual, and delete the request if you like.

- Written by the app (`recordAccessRequest` in `src/firebase/access.ts`) when the access check fails, before signing the user out.
- **Best-effort**: a failed write (e.g. a retry within the minute the rules require) is logged to the console and never stops the denial. Because the client records it, someone bypassing the app is not recorded: it is a convenience list, not an audit log.

**Domain types**: the application layer uses a storage-agnostic `Board` type (with `Date` instead of Firestore `Timestamp`). Conversion to and from Firestore documents happens only in the Firestore data-access layer, so no Firebase types leak into components or stores. `BoardWriting` is `{ content: string; inks: InkRun[] }` with `InkRun` `{ ink: MarkerInk; length: number }`; runs are kept normalized (covering `content` exactly, no empty runs, neighbours of different inks). `Board` extends it with `hasSketches` and the rest, and `BoardUpdateInput` is it plus `hasSketches`. A `Stroke` (`src/types/sketch.ts`) holds its points decoded.

## Security

Anyone can sign in with Google, and the Firebase web config is public, so what protects the data is enforced on the server: App Check and the security rules. Client-side checks (the access check, the save debounce and spacing, the editor's length limit) only make the app behave well for honest users; anyone signed in can call the Firestore SDK directly with their own token.

This is the path of a board update, the most heavily checked request:

```mermaid
flowchart TD
    request["Board update from a client"] --> appcheck

    subgraph service["Firebase service"]
        appcheck["Valid App Check token<br/>(not checked by the emulators)"]
    end

    subgraph rules["firestore.rules: all must pass"]
        verified["Signed in, with a verified email"]
        allowed["allowedUsers entry for the lowercase email"]
        owner["createdAt.uid is the signed-in user"]
        interval["First edit since creation, or<br/>over 500 ms since the last write"]
        fields["Fields and sizes valid"]
        stamps["createdAt unchanged, and updatedAt<br/>stamped by self at server time"]
        verified --> allowed --> owner --> interval --> fields --> stamps
    end

    appcheck --> verified
    stamps --> accepted["Written"]
    service -- "fails" --> rejected["Rejected"]
    rules -- "any check fails" --> rejected
```

### Access Rules

The rules are in `firestore.rules`, covered by tests in `tests/rules/`.

**Allowlist**

- Every board operation requires an **allowlisted, verified email**: `request.auth.token.email_verified` is true and `allowedUsers/<lowercase email>` exists. Removing an entry locks the user out immediately, whereas disabling their Auth account leaves their token valid for up to an hour.
- Users may `get` only their own `allowedUsers` entry, so the client can tell whether it has access (a missing entry reads as "no access", not an error). Listing and writing the allowlist are denied.

**Ownership**: boards are private to their owner, who is the creator, identified by `createdAt.uid` (no separate owner field).

- Read, update, and delete are allowed only when `createdAt.uid` matches the signed-in user.
- List queries must filter on `where('createdAt.uid', '==', uid)`; unfiltered queries are rejected. This single-field equality query needs no composite index.
- On create, `createdAt` and `updatedAt` must both be stamped with the signed-in user's uid and the server time. On update, `createdAt` is immutable and `updatedAt` must be re-stamped by the owner.

**Limits**

- `content` is capped at 100,000 characters (`BOARD_CONTENT_MAX_LENGTH`), so no write can approach Firestore's 1 MiB document limit.
- `inks`, when present, must be well-formed runs of the six named inks or lowercase hex colors, and at most 20,000 characters long (`BOARD_INKS_MAX_LENGTH`, about 1,700 to 2,000 color changes). Rules cannot check that the runs add up to the length of `content`; the client tolerates a mismatch.
- An update must come more than 500 ms after the board's last write (`updatedAt.time`). The first edit after a board is created is exempt (detected by `updatedAt == createdAt`), so writing straight away on a new board, or leaving it right after, is never rejected.
- Not limited: how many boards a user creates, and reads, which rules cannot rate-limit. The allowlist is the protection for both. A per-user board cap would need a counter document checked with `getAfter()` in a batched write, and is only worth adding if an allowlisted account is abused.

**Strokes**: created only by an allowlisted user on a board they own (one read of the board), with exactly `ownerUid` (theirs), `ink` (a named marker or lowercase `#rrggbb`, as in `inks`), `pen` (bool), `points` (at most 20,000 characters of comma-separated integers, `STROKE_POINTS_MAX_LENGTH`) and `drawnAt` (an integer). Read and delete only by their owner; list queries must filter on `ownerUid`. Never updated. A board's `hasSketches`, when present, must be a boolean.

**User settings**: `userSettings/{uid}` may be read and written only by that user, who must be allowlisted, with `themeChoice` (`light` or `dark`) and `customMarkerColor` (lowercase `#rrggbb`) as the only fields, both optional. Listing and deleting are denied. Writes are not rate-limited, since the client writes only on a toggle or on closing the color panel, the document cannot grow, and the allowlist covers abuse.

**Access requests**: `accessRequests/{uid}` may only be written by that signed-in user, with exactly `email` (equal to the token's email), `displayName` (string of at most 200 characters, or null) and `requestedAt` (the server's time), and updated at most once a minute. Clients cannot read, list or delete requests; only the console can.

### App Check

App Check (reCAPTCHA Enterprise) attests that requests come from this web app, and it is **enforced for Cloud Firestore and Authentication** in `vs-valiance-studios-dev`, so both reject calls from scripts that only have the (public) web config, even with an allowlisted account's token. It does not stop someone using the real site in a browser; the allowlist covers that. It is used on the dev project too, since that project is public, on billing, and in use.

- **Client** (`activateAppCheck` in `src/firebase/appCheck.ts`, called from `src/firebase/index.ts`): `initializeAppCheck` with `ReCaptchaEnterpriseProvider` and token auto-refresh, before Auth and Firestore are created. It is skipped against the emulators (which do not check App Check) and when no site key is set, so `npm run dev`, the emulator tests and the E2E tests are unaffected.
- **Site key**: `VITE_APPCHECK_SITE_KEY` in `.env.staging` (site keys are public). `scripts/check-firebase-config.ts` fails a deploy without it, because with enforcement on, a build without App Check is locked out.

- **Enforcement** is a per-service switch for the whole project, not per app, so a new app in `vs-valiance-studios-dev` must send valid tokens from its first deploy, with no monitoring period (see [Console Setup](docs/DEPLOYMENT.md#console-setup)).

Console setup and debug tokens are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#app-check-setup).

## Board Editing and Saving

### The Editor

A Tiptap editor limited to plain lines of colored text (`src/editor/`: document, paragraph, text, the `Ink` mark, undo/redo, placeholder, `ContentLimit`). There is no bold, headings or lists. Tiptap's document format stays inside `WhiteboardSheet` and `src/editor/`: the sheet takes and emits a `BoardWriting`, so the rest of the app never sees it.

```mermaid
flowchart LR
    editor["ProseMirror document<br/>paragraphs with Ink marks"]
    writing["BoardWriting<br/>content and InkRun[]"]
    firestore[("Firestore document<br/>content and inks string")]
    local[("localStorage JSON<br/>content and InkRun[]")]

    editor -- "fromEditorDoc" --> writing
    writing -- "toEditorContent" --> editor
    writing -- "encodeInks" --> firestore
    firestore -- "decodeInks" --> writing
    writing <-- "as runs, re-normalized on read" --> local
```

- The `Ink` mark's plugin keeps the current ink in ProseMirror's stored marks after every change, so typing anywhere, even inside text of another color, writes in the marker in hand. Pasted and dropped text is recolored to it. Text a change brings in with no ink at all (ProseMirror reads some typing back from the DOM, e.g. typing over a select-all, which skips stored marks) gets it as well, so no text is ever uncolored. Undo restores the earlier colors.
- A board holds at most 100,000 characters, counting each line break (`ContentLimit`; Tiptap's CharacterCount does not count line breaks).

### Saving

Writing is auto-saved 800 ms after the last keystroke. Saves run one at a time and re-check the text afterwards, so text typed during a save is written too and writes can never land out of order.

```mermaid
sequenceDiagram
    actor User
    participant Sheet as WhiteboardSheet
    participant View as BoardView
    participant Store as boards store
    participant Repo as BoardRepository

    User->>Sheet: Types
    Sheet->>View: change(BoardWriting)
    View->>View: Status "Saving…", restart the 800 ms debounce
    Note over View: Leaving the board or Retry flushes the debounce (flushSave)
    View->>View: save(), or join the runningSave

    loop Until storage matches the screen
        View->>View: Wait out 500 ms since the last acknowledged write
        View->>Store: saveBoardWriting(id, writing)
        Store->>Repo: update(id, writing)

        alt Acknowledged
            Repo-->>View: Resolved, record savedWriting and lastSavedAt
        else Rejected
            Repo-->>View: Error, status with Retry, loop ends
        end
    end

    Note over View: With no rejection, the status reads "All changes saved"
```

- **Write spacing**: writes to a board are kept at least 500 ms apart (`BOARD_MIN_SAVE_INTERVAL_MS`), counted from when the previous write was acknowledged, because the rules reject writes that come closer together. Usually only a save of text typed during the previous save waits.
- **Joining a save**: `save()` returns the save in progress (`runningSave`) instead of returning at once when one is running, so renaming, deleting and leaving the board can all wait for it. A rename is a write like any save, so it first waits for pending writing (`flushSave`) and the 500 ms gap.
- **Leaving the board**: pending writing is flushed by the in-component route guards (and on unmount), so navigating away never loses an edit. Closing the tab mid-pause can still lose the last keystrokes; there is no `beforeunload` prompt.

### Sketching

A **Text / Sketch** switch on the marker tray. In sketch mode the writing is locked (`setEditable(false)`), the tray adds **Pen**, **Eraser**, **Undo** and **Redo**, and the markers color new strokes rather than the writing. Outside sketch mode, strokes stay visible but pointers go through to the writing. `SketchLayer` is an SVG over the writing that draws the strokes and takes the pointer while sketching. `WhiteboardSheet` owns the strokes and their undo history (`SketchHistory`), and `BoardView` saves them.

**Layout**: strokes have fixed positions, but writing reflows with the board's width, so a circle drawn around a word would miss it on another screen. Every board's text size follows the board's width (below), so on a wide board a board with no strokes reflows at the same size a sketched one is shown at; without strokes it never goes below 24px (`max(1.5rem, 2.49cqi)`). Once it has strokes, or while in sketch mode, the writing is laid out in a column a fixed number of characters wide, and everything in it is measured in `em`:

```mermaid
flowchart TD
    frame["Writing area (container-type: inline-size)<br/>its width sets the text size<br/>(at least 24px on a board without strokes)"]
    size["Text size: max(0.9375rem, 2.49cqi)<br/>follows the board's width, so the column fills it,<br/>at least 15px (or the user's larger text setting) on phones"]
    column["Writing column, 40em wide<br/>24px text on 40px lines at full size"]
    svg["SketchLayer, over the column<br/>strokes in sketch units, 960 across (24 per em),<br/>scaled to the column's width"]
    wraps["Every line holds the same words on every screen,<br/>and strokes stay on the words they mark"]
    scroll["Below the minimum size the column is wider than the board<br/>and scrolls sideways inside it"]

    frame --> size --> column
    column --> svg
    column --> wraps
    svg --> wraps
    size -- "at the minimum" --> scroll
```

- **One font everywhere**: the bundled Caveat Brush. System marker fonts differ by OS (Marker Felt on macOS, Segoe Print on Windows), which would wrap the same text differently. `font-size-adjust: from-font` keeps a fallback close in size while the font loads, and strokes stay hidden until it has loaded (`document.fonts.load`), so they never show over writing that will rewrap.
- **Phones**: at the 15px floor the column is about 600px wide, so a phone upright shows a little over half a line and scrolls sideways; on its side, most of a line. Browser zoom and OS text size enlarge the text and widen the column without changing where lines wrap.
- **Why not scale with a transform**: an earlier version (PR #17) laid the column out at 960 px and scaled it with a CSS transform. That shrank phone text to about 8px, and needed `ResizeObserver`s to keep the scale and height in step.
- **Turning sketching on** switches a board to this layout before the first stroke, so strokes are always drawn on the layout they will be shown on. On a board about 1050px wide or more the text keeps its size, so the lines barely move; on narrower ones it shrinks from 24px to fit the column. Undoing every stroke and going back to text reflows the board again.

**Input**: Pointer Events, so mouse, finger and pen share one code path; coalesced events fill in fast movement.

```mermaid
flowchart TD
    down["pointerdown on SketchLayer, in sketch mode"]
    busy{"A pen or mouse already<br/>drawing or erasing?"}
    ignore["Ignore it, so a palm cannot<br/>scroll the board under the stroke"]
    kind{"Pointer type"}
    takeover["Stop tracking fingers already down;<br/>drop a finger's stroke or erasing in progress"]
    finger{"Two fingers down,<br/>or a pen used already?"}
    tool{"Tool"}
    pan["Scroll the board: the fingers' midpoint moves it<br/>(TouchPan, pan event, scrollLeft and scrollTop)"]
    pen["Draw a stroke in the marker in hand,<br/>pressure from the pen, or simulated from speed"]
    erase["Erase every whole stroke within 10 units"]
    done["On release: simplify the stroke (fitPoints),<br/>record it in SketchHistory, emit sketch(changes)"]

    down --> busy
    busy -- "yes" --> ignore
    busy -- "no" --> kind
    kind -- "touch" --> finger
    kind -- "pen" --> takeover --> tool
    kind -- "mouse" --> tool
    finger -- "yes: cancel any stroke started" --> pan
    finger -- "no" --> tool
    tool -- "pen" --> pen --> done
    tool -- "eraser" --> erase --> done
```

- **Palm rejection**: once a pen has been used, the pen draws and fingers only scroll. Fingers that land while a pen draws are ignored, and a pen coming down while a finger draws takes over, dropping what the finger did, since it was most likely the hand holding the pen.
- **iPadOS gestures**: in sketch mode the layer has `touch-action: none`, and cancels `touchstart` and `touchmove` (non-passive listeners added in `mounted`, since Vue's are passive), so the browser's gestures never see a touch. Otherwise iPadOS reads a palm beside the pen as a pinch and cancels the stroke, or takes a quick second stroke as a double tap. The board also turns off text selection and the press-and-hold callout (`whiteboard-sheet--sketching`), so a press is not read as selecting the writing under the sketch. This follows the notepad's sketch pad in `plain-html-toolbox`. The page cannot be pinch-zoomed while sketching; one finger draws, and two scroll the board. Mouse wheels and trackpads scroll it natively. The scroll container has `overscroll-behavior: contain`, and `scroll-axis-lock: none` where supported, so scrolling diagonally is not locked to one axis.
- **Lines**: `perfect-freehand` shapes each stroke into an outline, filled as an SVG path; a pen's pressure varies the width. A finished stroke is saved exactly as drawn, so it keeps the shape it had while drawing; only a very long scribble is simplified (Ramer–Douglas–Peucker, `fitPoints`), harder and harder until it fits the rules' 20,000-character cap. Simplifying every stroke made them visibly change when the pen lifted: `perfect-freehand` draws sparse points differently, and the simplification ignores pressure.
- **Eraser and undo**: the eraser removes whole strokes, and one eraser gesture is one undoable step. `SketchHistory` covers drawing and erasing for the current visit, separately from the editor's text undo; undoing an erase adds the same strokes back. Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z, Cmd on macOS) undo and redo in sketch mode, except in a text field.
- **Tray as a toolbar**: the tray is one `role="toolbar"` tab stop, and the arrow keys, Home and End move between its buttons. Browsers with `focusgroup` do this natively; `installRovingFocus` (`src/utils/rovingFocus.ts`) does it elsewhere.

**Saving strokes**: strokes are their own documents, so they save separately from the writing, and the board's 500 ms write gap does not apply to them. They save once sketching pauses: 2 seconds (`SKETCH_SAVE_DEBOUNCE_MS`) after the last change, and never while a stroke or eraser sweep is under way, so saving does not compete with drawing. `SketchLayer` reports each stroke's start and end (`stroking`), and `BoardView` holds the save while one runs.

```mermaid
sequenceDiagram
    actor User
    participant Sheet as WhiteboardSheet
    participant View as BoardView
    participant Store as boards store
    participant Repo as SketchRepository

    User->>Sheet: Puts the pen down
    Sheet->>View: stroking(true)
    View->>View: Hold off saving (cancel saveSketchLater)
    User->>Sheet: Lifts it, having drawn or erased<br/>(or undoes or redoes, with no stroking)
    Sheet->>View: sketch(changes, strokeCount)
    View->>View: Queue the changes, dropping a waiting add<br/>when its stroke is removed before it saves
    View->>View: hasSketches = strokeCount > 0
    Sheet->>View: stroking(false)
    View->>View: saveSketchLater: wait 2 s with the pen up,<br/>restarting on the next change

    Note over View: After the pause, save the board's hasSketches<br/>with the writing (save), and the queue (saveStrokes)

    loop Until the queue is empty
        View->>Store: addStroke or removeStroke
        Store->>Repo: add(boardId, stroke) or remove(boardId, strokeId)

        alt Acknowledged
            Repo-->>View: Resolved, the change leaves the queue
        else Rejected
            Repo-->>View: Error, "Could not save your sketch." with Retry,<br/>the change stays first in the queue
        end
    end
```

- Changes save **in order, one at a time**, since an undo can remove and re-add the same stroke.
- Strokes share the save status, and are flushed with the writing (`flushSave`) before leaving, renaming or deleting the board.
- **Collection cards** show a sketch icon for `hasSketches`. The preview stays text-only, since drawing it would need every board's strokes, a read each.

## Demo Mode

Visitors can use the app without an account, with their boards kept in this browser's `localStorage`. Everything after the login page works the same as for a Google account; the views do not know which kind of session they are in.

- **Starting**: the login page's **Demo Mode** button. A first-time visitor is asked for a name (`DemoModeDialog`, required, at most 50 characters), which becomes the session's `displayName`. A returning visitor in the same browser goes straight in under their saved name; under the Demo Mode button, the login card greets them in a tinted panel (their initial, "Welcome back, Grace") with a **Not you?** button. That asks someone new for a name, warning that starting deletes the previous visitor's demo boards (`enterDemoAsSomeoneNew`, which calls `clearDemoBoards`); cancelling keeps everything.
- **Demo link** (`/demo`, for a resume or LinkedIn): goes straight to the boards with no name prompt. A returning visitor enters under their saved name; a first-time one enters as "Guest" (`DEMO_GUEST_NAME`, through the auth store's `enterDemoAsGuest`). An existing session, Google or demo, is kept.
- **Session**: a demo session has uid `demo`, no email and no photo. The auth store's `enterDemo(name?)` starts one (returning `false` when there is no name given or saved, so the login page can ask), and the `isDemo` getter drives the app bar's "Demo" chip. The route guard only checks for a session, so demo sessions pass it.
- **Profile** (`DemoProfileStorage`, key `whiteboard.demo.profile`): `{displayName, active}`. `active` is what keeps a demo session across reloads: `init()` resumes it before Firebase reports its (empty) auth state, and Firebase reporting no user does not end a demo session. Signing out clears `active` but keeps the name and the boards, which is how the next visit skips the name prompt. An unreadable profile counts as none.
- **Boards** (`LocalStorageBoardRepository`, key `whiteboard.demo.boards`): a JSON array of boards, dates as ISO strings and inks as runs, re-normalized on read. Methods are `async`, so a storage error such as a full quota (browsers allow roughly 5 MB per origin) rejects and shows as a failed save. There are no Firestore rules here; the views' own limits (title length, content length) still apply. Like the rules, the repository rejects a blank title in `create` and `rename`, so both implementations agree on it.
- **Sample boards** (`SAMPLE_BOARDS` in `src/demo/sampleBoards.ts`, written as inked pieces of text and joined with `writingFromSegments`): `createBoardRepository` passes them to `LocalStorageBoardRepository` as seed boards. When the boards key is missing, the first read writes them (so their ids stay fixed from then on). Deleting every board stores `[]`, so they do not come back; `clearDemoBoards` removes the key, so someone new starting in the same browser gets them again.
- **Strokes** (`LocalStorageSketchRepository`, one key per board, `whiteboard.demo.strokes.<boardId>`): each board's strokes, with points encoded as in Firestore, so saving a stroke does not rewrite every board. Deleting a demo board deletes its strokes, and "Not you?" deletes every board's strokes along with the boards.
- **Not covered**: a demo visitor cannot carry their boards into a Google account, and clearing site data deletes them. Demo writes still wait out the 500 ms save interval meant for Firestore, which is harmless.

## Environments and Delivery

Each command runs in one Vite mode, and that mode's env file decides which backend it reaches. Only `dev:staging` and deploys (by hand or from CI) touch real infrastructure. Details are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

```mermaid
flowchart LR
    subgraph local["Local commands"]
        dev["npm run dev"]
        e2e["npm run test:e2e<br/>(Playwright, with its own<br/>dev server on port 5174)"]
        seed["npm run emulators<br/>(with the seed script)"]
        emu["npm run test:emulator"]
        unit["npm run test:unit"]
        devStaging["npm run dev:staging<br/>(with an App Check debug token)"]
    end

    subgraph emulators["Emulators: project demo-whiteboard-app"]
        emuNamed[("Auth + Firestore<br/>database vue-whiteboard-app")]
        emuDefault[("Firestore only<br/>database (default)")]
    end

    jsdom["jsdom, no backend"]
    real[("vs-valiance-studios-dev<br/>database vue-whiteboard-app")]

    dev -- ".env.development" --> emuNamed
    e2e -- ".env.development" --> emuNamed
    seed --> emuNamed
    emu -- "rules-unit-testing" --> emuDefault
    unit --> jsdom
    devStaging -- ".env.staging" --> real
```

Merging to `main` releases: CI checks every pull request and every push to `main`, and a push to `main` that passes deploys to the dev project. `npm run deploy` does the same deploy by hand, for trying a branch. The predeploy steps run for every deploy that includes Hosting, whichever started it:

```mermaid
flowchart TD
    pr["Pull request"] --> ci
    push["Push to main<br/>(a merged pull request)"] --> ci
    subgraph ci["ci.yml"]
        checks["checks<br/>check (format and lint),<br/>type-check, build, test:unit"]
        emuTests["emulator-tests<br/>test:emulator, test:e2e"]
    end
    ci -- "push to main,<br/>both jobs passed" --> deployJob["deploy-staging, calling deploy.yml<br/>(GitHub environment staging)"]
    deployJob --> wif["Workload Identity Federation<br/>pool github, provider vue-whiteboard-app<br/>this repository's main only"]
    wif --> sa["sa-wb-github-deploy-dev"]
    sa --> fbDeploy
    byHand["npm run deploy<br/>(by hand)"] --> fbDeploy

    fbDeploy["firebase deploy<br/>--only hosting,firestore"] --> check["scripts/check-firebase-config.ts<br/>for the staging mode"]
    check -- "config or site key missing,<br/>emulators on, or debug token set" --> abort["Deploy refused"]
    check -- ok --> build["npm run build:staging<br/>vue-tsc, then a Vite build<br/>in the staging mode"]
    build --> hosting["Hosting site<br/>vs-valiance-studios-dev-whiteboard"]
    fbDeploy --> rules["firestore.rules and indexes<br/>database vue-whiteboard-app only"]
```

CodeQL also scans pull requests and `main` through GitHub's default setup, outside these workflows (see "Code Scanning" in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#code-scanning)).

## Project Status

Last updated 2026-12-08.

**Next**

- Serve security headers from Firebase Hosting: issue #45.

**Later**

- From the Modern Web Guidance skill: announce board sorting to screen readers (#42), follow the OS text-size setting (#43) and make the app installable (#44).
- Sketch mode follow-ups, if wanted: a sketch preview on collection cards, erasing parts of strokes, one undo for text and sketches together.
- A production Firebase project, if wanted: another alias in `.firebaserc`, filling in `.env.production`, and `production`-mode deploy scripts (see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)).

**Done**

*Boards*

- Opening a board from its card morphs the card's preview into the board with a view transition, and back again, focusing the card on return; skipped with reduced motion. Tried on desktop, iPad and a phone (2026-12-08).
- Sketch mode: a Text/Sketch switch on the tray, with pen, eraser, undo and redo; mouse, finger and pen input with pen pressure and palm rejection; strokes saved one document each in a `strokes` subcollection (or `localStorage` in demo mode); a sketch icon on collection cards. Sketched boards lay their writing out in an em-based column that wraps identically on every screen. The marker font is bundled (Caveat Brush).

- Board data layer (`BoardRepository`) and the boards store.
- Board Collection View: in-memory substring search, board grid, create dialog, empty and error states, whiteboard-style cards and a board count. Boards are listed most recently updated first by default, and a sort button beside the search sorts them by title, created date or last updated, in either order (kept until the page reloads).
- Single Board View: loading by id with loading, not-found and error states; dry-erase styled sheet, debounced auto-save, save status, and a flush when leaving the board.
- Marker tray and multi-color writing (a Tiptap editor), with colors stored as `inks` runs and shown in the collection previews.
- An RGB marker, first on the tray: a second click opens a panel with a spectrum and RGB and hex fields. Its color is saved per user.
- Renaming and deleting boards, from the board cards and from the board page.
- A full-screen button on the board, showing only the board and marker tray.
- On tablets and desktops, the board's title and delete button centered in the app bar, giving the board the rest of the window.
- The board and marker tray stay fixed on screen and the writing scrolls inside the board.
- A one-row marker tray on phones and tablets, scrolling sideways with full-size markers, and a one-row board header on phones.

*Sessions and access*

- Google sign-in with a route guard and post-login redirect; dismissing the popup is not treated as an error.
- Owner-only Firestore security rules with tests.
- Firestore safeguards: an email allowlist for all board access (with a "no access" message on the login page), a board content size cap, and a minimum gap between writes to one board. Denied sign-ins are recorded in `accessRequests`.
- App Check (reCAPTCHA Enterprise) in the client; the key is registered on the dev project and App Check is enforced for Cloud Firestore and Authentication there (2026-11-02).
- Demo Mode: a name-only session from the login page, with boards kept in `localStorage`; returning visitors go straight in. `LocalStorageBoardRepository` rejects blank titles, matching the Firestore rules.
- A `/demo` link that goes straight into demo mode (as "Guest" on a first visit), and three sample boards for new demo visitors.

*App shell*

- A custom Vuetify theme, with light and dark themes and a toggle in the app bar; follows the system setting until one is picked.
- A `userSettings` collection holding a signed-in user's theme and RGB marker color; demo visitors keep them in `localStorage`.
- The marker icon as the tab icon, with PNG fallbacks.
- The app bar avatar shows the Google profile photo (it had always fallen back to the initial, because `v-avatar` ignores `image` when given a slot).
- An About dialog in the app bar, on every page, linking to the public repository.

*Tooling and operations*

- The Vite+ toolchain: Oxfmt formats, Oxlint lints, `vp test` runs the unit tests, and ESLint covers Vue components only, holding their scripts to the same rules as `.ts` files (`lint-rules.ts`).
- GitHub Actions: checks on every pull request, and a release to the dev project on every push to `main`, signing in through Workload Identity Federation as `sa-wb-github-deploy-dev` (first release 2026-12-08). CodeQL scans through GitHub's default setup.
- Scaffolding, tooling (Vite+ with Oxfmt, Oxlint and Vitest; ESLint for Vue components; Playwright), and Firebase emulator setup. The E2E tests start their own dev server (port 5174, `development` mode) and never reuse a running one, so they cannot reach the real project through `npm run dev:staging`. `npm run emulators` seeds an allowlisted Dev User with a placeholder photo; E2E tests cover the avatar's photo and initial.
- `npm run emulators:stop` clears emulator ports left in use, finding emulators by command line rather than unreliable port listings. `npm run emulators` stops cleanly when the terminal running it closes (SIGHUP).
- Firebase Hosting deployment to the dev project, with the app pointed at the named `vue-whiteboard-app` database. The dev project is deployed and in use (`npm run deploy` after merging), with the allowlist in place.
- Env files follow one file per Vite mode: `.env.staging` (committed) replaces `.env.production.local`, deploys build with `--mode staging`, and `npm run dev:staging` runs locally against the dev project using an App Check debug token from `.env.staging.local`. The deploy check refuses a debug token.
- A budget alert on the project's billing account: $75, alerting at 50%, 90% and 100%. Alerts only: it does not cap spending.
- `npm audit` at 0, with `overrides` for three nested dependencies (see "Known Quirks" in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#known-quirks)).
- The repository is public, with a `README.md` for visitors (live demo link, screenshot, features, highlights, local setup).
- Mermaid diagrams throughout this document, with detail on the UI, development and deployment moved to `docs/`.
