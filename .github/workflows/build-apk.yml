name: Build Android APK

on:
  workflow_dispatch:
  push:
    branches: [ main ]

jobs:
  build:
    runs-on: ubuntu-latest

    steps:
      - name: Kodu çek
        uses: actions/checkout@v4

      - name: Node.js kur
        uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Java 21 kur
        uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '21'

      - name: Bağımlılıkları yükle ve web projesini derle
        run: |
          npm install --legacy-peer-deps
          npm run build

      - name: Android projesini hazırla ve senkronize et
        run: |
          if [ ! -d "android" ]; then
            npm install --legacy-peer-deps @capacitor/core @capacitor/cli @capacitor/android
            npx cap add android
          fi
          npx cap sync android

      - name: İnziva logosundan APK ikonu ve açılış ekranı üret
        run: |
          if [ -f "public/inziva-logo.png" ]; then
            mkdir -p assets
            cp public/inziva-logo.png assets/icon-only.png
            cp public/inziva-logo.png assets/icon-foreground.png
            cp public/inziva-logo.png assets/splash.png
            cp public/inziva-logo.png assets/splash-dark.png
            npx -y @capacitor/assets generate --android \
              --iconBackgroundColor '#120E0A' \
              --iconBackgroundColorDark '#120E0A' \
              --splashBackgroundColor '#120E0A' \
              --splashBackgroundColorDark '#120E0A'
          else
            echo "Uyarı: public/inziva-logo.png bulunamadı."
          fi

      - name: Kervan ve Mum canlı bildirim eklentisini Android projesine bağla
        run: |
          if [ -d "native-android" ]; then
            mkdir -p android/app/src/main/java/com/inziva/notif
            cp native-android/InzivaTimerService.java android/app/src/main/java/com/inziva/notif/
            cp native-android/InzivaNotificationPlugin.java android/app/src/main/java/com/inziva/notif/

            MAIN_ACT=$(find android/app/src/main/java -name "MainActivity.java" | head -n 1)
            if [ -n "$MAIN_ACT" ]; then
              PKG_LINE=$(head -n 1 "$MAIN_ACT")
              cat <<EOF > "$MAIN_ACT"
          $PKG_LINE

          import android.os.Bundle;
          import com.getcapacitor.BridgeActivity;
          import com.inziva.notif.InzivaNotificationPlugin;

          public class MainActivity extends BridgeActivity {
              @Override
              public void onCreate(Bundle savedInstanceState) {
                  registerPlugin(InzivaNotificationPlugin.class);
                  super.onCreate(savedInstanceState);
              }
          }
          EOF
              sed -i 's/^          //' "$MAIN_ACT"
            fi

            python3 - android/app/src/main/AndroidManifest.xml <<'PYEOF'
          import sys
          path = sys.argv[1]
          with open(path, "r", encoding="utf-8") as f:
              text = f.read()

          perms = [
              '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
              '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
              '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />',
          ]
          for p in perms:
              if p not in text:
                  text = text.replace("<application", p + "\n    <application", 1)

          service_xml = '''        <service
                      android:name="com.inziva.notif.InzivaTimerService"
                      android:enabled="true"
                      android:exported="false"
                      android:foregroundServiceType="dataSync" />'''

          if "com.inziva.notif.InzivaTimerService" not in text:
              text = text.replace("</application>", service_xml + "\n    </application>", 1)

          with open(path, "w", encoding="utf-8") as f:
              f.write(text)
          PYEOF
          fi

      - name: Debug APK oluştur
        working-directory: android
        run: |
          chmod +x gradlew
          ./gradlew assembleDebug

      - name: APK dosyasını yükle
        uses: actions/upload-artifact@v4
        with:
          name: Inziva-Android-APK
          path: android/app/build/outputs/apk/debug/app-debug.apk
