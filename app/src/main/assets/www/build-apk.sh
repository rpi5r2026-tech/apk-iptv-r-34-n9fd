#!/usr/bin/env bash
# بناء APK محلياً (يتطلب: Node 18+، JDK 17، Android SDK). الأسهل: استخدام GitHub Actions (انظر الدليل).
set -e
cd "$(dirname "$0")"
npm install
node scripts/prepare.js
[ -d android ] || npx cap add android
node scripts/patch-android.js
npx cap sync android
cd android && chmod +x gradlew && ./gradlew assembleDebug
echo "✔ الملف: android/app/build/outputs/apk/debug/app-debug.apk"
