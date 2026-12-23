# Enabling the Android APK build (one-time, 30 seconds)

The Capacitor GitHub Actions workflow is ready (`.github/workflows/build-android.yml` in the
working copy). It could not be pushed from Termux because the GitHub CLI token is missing the
`workflow` scope — GitHub refuses to let OAuth tokens create workflow files without it.

## Option A — grant the scope, then push the workflow (recommended)

```bash
gh auth refresh -h github.com -s workflow   # approve in the browser once
cd Aurora
git add .github
git commit -m "ci: build Android APK with Capacitor"
git push
```

The **Build Android APK** workflow then runs automatically; download `aurora-debug-apk`
from the run's Artifacts section.

## Option B — add it in the web UI

Create `.github/workflows/build-android.yml` in the GitHub web UI and paste the workflow
YAML from the local working copy (or ask Aurora's maintainerAI to regenerate it).

## Workflow summary

- Triggers: push to `main`, or manual **Run workflow**
- Steps: Node 20 + Java 17 → `npm install` → `npx cap add android` (if missing) →
  `npx cap sync android` → `./gradlew assembleDebug` → uploads `app-debug.apk` as an artefact
