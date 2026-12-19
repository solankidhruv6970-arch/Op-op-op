# Suhani (सुहानी) — Virtual Companion Android APK & Web App

Real-time Hindi/Hinglish/English AI voice companion (**Suhani**) powered by Gemini Live API, featuring Brain Memory, Context Thinking, Daily Self-Improvement Learning, and Voice-Only Phone Control, packaged with Capacitor for Android and automated via GitHub Actions.

## GitHub से Android APK कैसे बनाएं और फोन में इंस्टॉल करें

1. **GitHub पर कोड Push / Export करें**:
   इस पूरे प्रोजेक्ट को अपने GitHub रिपॉजिटरी (`main` या `master` ब्रांच) में पुश करें।
2. **ऑटोमैटिक APK बिल्ड (GitHub Actions)**:
   पुश होते ही `.github/workflows/build-apk.yml` अपने आप चल जाएगा (या आप GitHub के **Actions** टैब से **Run workflow** दबा सकते हैं)।
3. **APK डाउनलोड करें**:
   बिल्ड पूरा होने पर (लगभग 2-3 मिनट), आप दो जगह से `.apk` डाउनलोड कर सकते हैं:
   - **GitHub Releases** टैब (फोन ब्राउज़र से सबसे आसान — सीधे `Virtual-Companion-v...-debug.apk` डाउनलोड करें)।
   - **GitHub Actions** रन पेज के नीचे **Artifacts** सेक्शन (`Virtual-Companion-APK`)।
4. **फोन में सेटअप**:
   - APK इंस्टॉल करके **Virtual Companion (Suhani)** खोलें।
   - **Settings** में जाकर या तो अपनी **Gemini API Key** डालें (सीधे फोन से बात करने के लिए), या अपना होस्ट किया हुआ **Server URL** डालें।
   - माइक और Accessibility की परमिशन **Allow** करें और सुहानी से बात शुरू करें!

## Local Commands

```bash
npm install
npm run dev          # Express + Vite full-stack server on port 3000
npm run cap:sync     # Build web app & sync into android/
npm run android:apk  # Build debug APK locally (requires Android SDK + JDK 21)
```
