#!/usr/bin/env bash
# Prova dell'aggiornamento dall'app sull'emulatore: installa un APK che si crede v2.7.9 (firmato come le release),
# entra senza account, tocca «Update» nel banner e controlla che Android installi l'ultima release sopra.
OUT=update-check; mkdir -p $OUT
PKG=it.irontrack.app
ui() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml "$OUT/ui.xml" >/dev/null 2>&1; }
texts() { ui; echo "== testi ($1)"; grep -o '\(text\|content-desc\)="[^"]\{2,60\}"' $OUT/ui.xml | head -25; adb exec-out screencap -p > "$OUT/$1.png"; }
tap() { # tocca il primo elemento il cui testo è esattamente $1 (senza maiuscole/minuscole)
  ui
  xy=$(python3 -c "
import re,sys
x=open('$OUT/ui.xml').read()
for n in re.findall(r'<node [^>]*>', x):
    t=(re.search(r'text=\"([^\"]*)\"',n) or [None,''])[1]; d=(re.search(r'content-desc=\"([^\"]*)\"',n) or [None,''])[1]
    if sys.argv[1].lower() in (t.strip().lower(), d.strip().lower()):
        a=list(map(int,re.findall(r'bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]', n)[0])); print((a[0]+a[2])//2,(a[1]+a[3])//2); break
" "$1")
  [ -n "$xy" ] && adb shell input tap $xy && echo "toccato $1"
}
version() { adb shell dumpsys package $PKG | grep -E "versionName|versionCode" | head -2; }

adb uninstall $PKG || true
adb install apk/old.apk
version
# «Installa app sconosciute» per Ferro: in prova si concede da adb (l'app mostra comunque il passaggio)
adb shell appops set $PKG REQUEST_INSTALL_PACKAGES allow
# permesso delle notifiche già dato: la finestra di Android coprirebbe il banner
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS
adb logcat -c
adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1
sleep 15; texts avvio
# emulatore appena acceso: a volte compare «Pixel Launcher isn't responding»
# («Wait» a volte non basta: si chiude il launcher, che Android riavvia, e si riapre Ferro; fino a 4 volte)
for k in 1 2 3 4; do
  grep -q "isn't responding" $OUT/ui.xml || break
  tap "Close app" || tap "Wait"; sleep 5
  adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1; sleep 15; texts avvio-$((k + 1))
done
tap "Use without an account"; tap "Usa senza account"; sleep 10
tap "Skip"; tap "Salta"; sleep 3
tap "Allow"; tap "Consenti"; sleep 2
texts banner
tap "Update"; tap "Aggiorna"
for i in $(seq 1 24); do
  sleep 5
  top=$(adb shell dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity")
  echo "$i: $top"
  echo "$top" | grep -qi packageinstaller && break
done
texts dopo-update
# finestra del programma di installazione: «Update» / «Aggiorna»
tap "Update"; tap "Aggiorna"; tap "Install"; tap "Installa"
sleep 25
texts installato
echo "== versione dopo l'aggiornamento"; version
adb logcat -d > $OUT/logcat.txt
echo "== log"; grep -E "FerroUpdate|DownloadManager|PackageInstaller|Capacitor/Console|AndroidRuntime|FATAL" $OUT/logcat.txt | tail -60
adb shell dumpsys package $PKG | grep -q 'versionName=v2.8' && echo "AGGIORNAMENTO RIUSCITO" || { echo "AGGIORNAMENTO NON RIUSCITO"; exit 1; }
