#!/usr/bin/env bash
# Installa l'app dell'orologio su un emulatore Wear OS già acceso, lancia i test e scarica le schermate in wear-test/.
set -euo pipefail
out=android/wear/build/outputs/apk
adb install -r -g "$out/debug/wear-debug.apk"
adb install -r -g "$out/androidTest/debug/wear-debug-androidTest.apk"
adb shell input keyevent KEYCODE_WAKEUP
adb shell svc power stayon true
mkdir -p wear-test
adb shell am instrument -w it.irontrack.app.test/androidx.test.runner.AndroidJUnitRunner | tee wear-test/esito.txt
adb pull /sdcard/Android/data/it.irontrack.app/files wear-test/schermate || true
adb logcat -d > wear-test/logcat.txt
grep -E "FerroWatch|AndroidRuntime|ForegroundService" wear-test/logcat.txt | tail -30 || true
# TEMPORANEO: schermate nel log
for f in $(find wear-test/schermate -name '*.png' | sort); do echo "PNG $(basename "$f") $(base64 -w0 "$f")"; done
# «am instrument» esce con 0 anche quando un test fallisce
grep -q '^OK (' wear-test/esito.txt
