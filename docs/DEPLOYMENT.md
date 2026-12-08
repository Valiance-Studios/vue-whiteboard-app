# Deployment and App Check Operations

How releases and deploys work, and how to set up App Check in the consoles. The pipeline diagram is under "Environments and Delivery" in [ARCHITECTURE.md](../ARCHITECTURE.md#environments-and-delivery), and what App Check protects is under "Security" there.

## Deployment

Firebase Hosting, deployed by CI on every push to `main` (see [Releasing](#releasing)) or by hand, to the dev project `vs-valiance-studios-dev` (`dev` alias in `.firebaserc`). There is no production project yet, so deploys build in the `staging` mode (`.env.staging`); adding production means another alias and filling in `.env.production`, not a rework. `default` stays the `demo-whiteboard-app` emulator project so a stray `firebase` command cannot reach real infrastructure.

- **First-time setup**: `firebase login`. The web app config and App Check site key are already in the committed `.env.staging`.
- **Allowlist**: before the first rules deploy, add `allowedUsers/<lowercase email>` (no fields) to the `vue-whiteboard-app` database in the Firebase console for each person who should have access, or everyone, including you, is locked out. Add and remove people the same way later; no deploy is needed.
- **Deploy by hand**: for trying a branch on dev before it merges. `npm run deploy` (hosting + Firestore rules and indexes), or `npm run deploy:hosting` / `npm run deploy:rules` for one of them. All three are pinned to `--project dev`. `firebase deploy --dry-run` validates a deploy, including the predeploy build and rules compilation, without publishing.
- **Own Hosting site**: `vs-valiance-studios-dev-whiteboard` (`hosting.site` in `firebase.json`), served at https://vs-valiance-studios-dev-whiteboard.web.app. The project's default site is left free for other Valiance Studios apps, and deploys here cannot affect them. A custom domain, if one is wanted later, attaches to this site without redeploying.
- **Predeploy checks**: `hosting.predeploy` runs `node scripts/check-firebase-config.ts staging` and then `npm run build:staging` (`vite build --mode staging`), so a deploy fails early if the config, the database id or the App Check site key is missing, the config points at the emulators, or an App Check debug token is set (from `.env.staging.local`), rather than serving an app that cannot reach Firebase or that anyone could get past App Check with. Remove or rename `.env.staging.local` before deploying. `npm run build` on its own builds the `production` mode, which needs no credentials, since it doubles as the type and bundle check.
- **Rules target**: the `firestore` entry in `firebase.json` is the **array form with an explicit `database`**, so a rules deploy can only ever reach `vue-whiteboard-app`. The single-object form would deploy to `(default)` and could overwrite another app's rules in the shared project.
- **Hosting behavior**: SPA routing needs the `**` → `/index.html` rewrite, or reloading `/boards/:id` would 404. Hashed assets under `/assets` are served immutable for a year; `index.html` is not cached.
- **Authorized domains**: after the first deploy, add the hosting domain to **Authentication > Settings > Authorized domains** if a custom domain is used. `*.web.app` and `*.firebaseapp.com` are authorized automatically.
- **No Hosting emulator**: it is deliberately not part of `npm run emulators` (`--only auth,firestore`): local work is served by Vite on port 5173, and the Hosting emulator would serve a stale `dist`.

## Releasing

Merging a pull request releases it. When a push to `main` passes CI, the `deploy-staging` job in `.github/workflows/ci.yml` deploys Hosting and the Firestore rules and indexes to `vs-valiance-studios-dev`, through `.github/workflows/deploy.yml`. It runs the same `npx firebase deploy --only hosting,firestore` as `npm run deploy`, so the predeploy checks and the `staging` build are the same as from a laptop. So a pull request must be ready to release before it merges:

1. If the change is worth trying on the real project, deploy the branch with `npm run deploy` and try it on [vs-valiance-studios-dev-whiteboard.web.app](https://vs-valiance-studios-dev-whiteboard.web.app).
2. Do anything the change needs in the consoles first, such as a setting or a role; the pull request's Notes list it. New indexes deploy with the release, and take a few minutes to build.
3. Merge.

There is no production project yet, so a release deploys only to dev. Adding production is a second job in `ci.yml` that calls `deploy.yml` with that project, after `deploy-staging`, plus a check that only `main`'s latest commit reaches production (bible-center's `check-release.ts`), since a newer run on `main` waits rather than cancels an older one.

**Undoing a release:** revert the pull request, which releases again. For a broken site, roll Hosting back at once in the Firebase console under Hosting > release history; the next release replaces it.

### How GitHub Signs In

The deploy job has no stored key. The dev project trusts GitHub through Workload Identity Federation:

- **Pool `github`, provider `vue-whiteboard-app`:** accepts GitHub's tokens only when `assertion.repository_id` is this repository's id (`1437419909`, which survives renames) and `assertion.ref` is `refs/heads/main`.
- **GitHub environment `staging`:** only `main` may deploy to it, and it records each deployment.
- **Deploy service account `sa-wb-github-deploy-dev`:** the pool's principals for this repository may act as it (`roles/iam.workloadIdentityUser`). It has:

| Role | For |
| --- | --- |
| Firebase Hosting Admin (`roles/firebasehosting.admin`) | Hosting |
| Firebase Rules Admin (`roles/firebaserules.admin`) | Firestore rules |
| Cloud Datastore Index Admin (`roles/datastore.indexAdmin`), on the `vue-whiteboard-app` database only | Firestore indexes |
| Service Usage Consumer (`roles/serviceusage.serviceUsageConsumer`) | Checking the APIs the deploy uses are on |
| Firebase Viewer (`roles/firebase.viewer`) | Reading the project |

**The shared project:** `vs-valiance-studios-dev` hosts other Valiance Studios apps. `firebase.json` limits deploys to this app's Hosting site and database, and the index role is limited to the database by an IAM condition. Hosting Admin and Rules Admin cannot be narrowed that way, since Firebase Hosting and Firebase Rules do not support IAM conditions on resources, so the deploy account could change other apps' sites and rules if it were misused. That is accepted until each app has its own project; the provider's condition means only a workflow on this repository's `main` can use it.

If a deploy fails for lack of a permission, the job's log names it; grant the narrowest role that has it, and add it here.

To set it up, or in a new project, with `PROJECT` and `ENV`:

```sh
NUMBER=$(gcloud projects describe $PROJECT --format='value(projectNumber)')
REPO_ID=1437419909
DEPLOY=sa-wb-github-deploy-$ENV@$PROJECT.iam.gserviceaccount.com

gcloud services enable iamcredentials.googleapis.com sts.googleapis.com --project $PROJECT
# Skip if the project already has a github pool.
gcloud iam workload-identity-pools create github --project $PROJECT --location global \
  --display-name "GitHub Actions"
gcloud iam workload-identity-pools providers create-oidc vue-whiteboard-app --project $PROJECT --location global \
  --workload-identity-pool github --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.ref=assertion.ref" \
  --attribute-condition "assertion.repository_id == '$REPO_ID' && assertion.ref == 'refs/heads/main'"
gcloud iam service-accounts create sa-wb-github-deploy-$ENV --project $PROJECT \
  --display-name "Whiteboard GitHub deploy ($ENV)" --description "Deploys the whiteboard app from GitHub Actions on pushes to main."

for role in roles/firebasehosting.admin roles/firebaserules.admin roles/serviceusage.serviceUsageConsumer \
    roles/firebase.viewer; do
  gcloud projects add-iam-policy-binding $PROJECT --member "serviceAccount:$DEPLOY" --role $role --condition None
done
gcloud projects add-iam-policy-binding $PROJECT --member "serviceAccount:$DEPLOY" --role roles/datastore.indexAdmin \
  --condition "title=vue-whiteboard-app only,expression=resource.name.startsWith('projects/$PROJECT/databases/vue-whiteboard-app')"
gcloud iam service-accounts add-iam-policy-binding $DEPLOY --project $PROJECT --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/github/attribute.repository_id/$REPO_ID"
```

Then, in GitHub, create the environment with a deployment branch policy of `main` only, and add the project to `.github/workflows/ci.yml` as a deploy job, with its number and account.

### Code Scanning

CodeQL scans the repository with GitHub's **default setup** (Settings > Code security), as halo-drivers-ed does, rather than a workflow file. It analyzes JavaScript and TypeScript, and the GitHub Actions workflows themselves (for problems such as script injection from untrusted input), on pull requests, pushes to `main` and weekly. Its checks appear on pull requests as "CodeQL / Analyze (…) (dynamic)", and alerts under Security > Code scanning. It needs no build, and default setup adds languages as they appear, so nothing here maintains it.

## App Check Setup

### Console Setup

Steps 1 to 3 are for each new app, and step 4 is once per project. A future production project repeats them with its own key; the code does not change.

1. Google Cloud console > Security > reCAPTCHA (enable the reCAPTCHA Enterprise API if asked): create a **website** key for the hosting domains, `vs-valiance-studios-dev-whiteboard.web.app` and `vs-valiance-studios-dev-whiteboard.firebaseapp.com`, plus any custom domain. Do not enable a challenge; App Check uses score-based keys.
2. Firebase console > App Check > Apps: register the web app with the **reCAPTCHA Enterprise** provider and that site key.
3. Put the key in the mode's env file (`.env.staging` for the dev project) as `VITE_APPCHECK_SITE_KEY` and deploy.
4. **Enforce** for Cloud Firestore and Authentication (done for the dev project). Before enforcing a service that is not enforced yet, confirm that every app in the project using it sends App Check tokens: App Check > APIs shows verified and unverified requests, and unverified ones come from old cached builds, scripts, or a misconfigured domain. If an app breaks, unenforce in the console; it takes effect within minutes and needs no deploy, but it removes the protection for every app in the project.

Enforcement is a per-service switch for the whole project, not per app, so a project cannot enforce App Check for some registered apps while only monitoring others. A new app in `vs-valiance-studios-dev`, or in any project where a service is already enforced, therefore has no monitoring period: that service rejects the app's requests unless it sends valid tokens from its first deploy. Monitoring an app on its own would take a separate Firebase/GCP project for it, which is not needed for now.

### Debug Token

For `npm run dev:staging`. `localhost` is deliberately not a reCAPTCHA domain, so local runs against the dev project use a debug token instead.

1. Generate one, e.g. `node -e "console.log(crypto.randomUUID())"`.
2. Register it in Firebase console > App Check > Apps > (web app) > Manage debug tokens.
3. Put `VITE_APPCHECK_DEBUG_TOKEN=<token>` in a gitignored `.env.staging.local`.

`activateAppCheck` sets it as `self.FIREBASE_APPCHECK_DEBUG_TOKEN` before starting App Check. A registered debug token passes App Check, so the deploy check refuses any build that has one; revoke it in the console if it leaks.
