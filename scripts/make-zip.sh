#!/usr/bin/env bash
# Packages the source tree for upload to GitHub (excludes dependencies, build outputs, caches and secrets).
set -euo pipefail
cd "$(dirname "$0")/../.."
rm -f microflow-demo-source.zip
zip -rq microflow-demo-source.zip microflow \
  -x 'microflow/node_modules/*' 'microflow/*/node_modules/*' 'microflow/*/*/node_modules/*' \
     'microflow/*/*/dist/*' 'microflow/out/*' 'microflow/apps/desktop/out/*' 'microflow/apps/desktop/release/*' 'microflow/apps/desktop/renderer/*' \
     'microflow/apps/mobile/android/.gradle/*' 'microflow/apps/mobile/android/build/*' 'microflow/apps/mobile/android/app/build/*' \
     'microflow/apps/mobile/android/app/src/main/assets/public/*' 'microflow/apps/mobile/android/capacitor-cordova-android-plugins/*' \
     'microflow/apps/mobile/android/local.properties' 'microflow/test-results/*' 'microflow/playwright-report/*' 'microflow/.git/*' \
     'microflow/*.keystore' 'microflow/*.jks' 'microflow/.env*' 'microflow/microflow-demo-source.zip'
ls -lh microflow-demo-source.zip
