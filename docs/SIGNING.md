# Signing & updates — how "install over the old app" works

Android only lets an APK update an installed app when **all three** stay identical/increasing:

1. **Same `applicationId`** — `com.aurora.music` (in `capacitor.config.json` / `android/app/build.gradle`). Never change it after first release.
2. **Same signing key** — every release APK is signed with the one release keystore (`alias: aurora`, CN=Aurora Music). It lives **only** in GitHub Secrets (`KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`) plus a local backup in `./keystore/` on the dev machine (gitignored).
3. **Increasing `versionCode`** — the CI workflow sets `versionCode = 1000 + run_number` on every build, so it always goes up. `versionName` comes from `package.json` → bump `version` there for user-visible releases (e.g. `1.1.0`).

## ⚠️ Back up the keystore

If the keystore (or the GitHub secrets) is lost, **no future build can ever update the installed app** — users would have to uninstall first. Keep an offline copy of `keystore/aurora-release.keystore` + password somewhere safe (password manager / encrypted backup). Never commit it to git — this repo is public.

## Restore local release signing (any machine)

```bash
# decode the keystore from the secret value (or copy ./keystore/ from the dev machine)
echo "$KEYSTORE_BASE64" | base64 -d > android/app/aurora-release.keystore
cat > android/keystore.properties <<EOF
storeFile=aurora-release.keystore
storePassword=$KEYSTORE_PASSWORD
keyAlias=aurora
keyPassword=$KEY_PASSWORD
EOF
cd android && ./gradlew assembleRelease
```

## First-install note

A debug-signed APK (built locally without `keystore.properties`) has a *different* signature, so the first signed release cannot install over it — uninstall the debug build once, install the signed APK, and every update after that installs in place.

## Publishing (later)

The release APK can be sideloaded directly. For Play Store, add `bundleRelease` and upload the `.aab` signed with the same keystore — the update mechanics are identical.
