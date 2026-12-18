// Capacitor configuration for packaging NetScope as a native Android APK.
// Allows local LAN HTTP requests (e.g. http://192.168.0.1/HNAP1/) strictly on your private Wi-Fi
// without browser HTTPS mixed-content blocks, while leaving room for native Android plugins
// (WifiManager, mDNS/NSD Discovery, Foreground Monitoring Service).
//
// Setup commands (run locally when ready to build APK):
//   npm install @capacitor/core @capacitor/cli @capacitor/android
//   npm run build
//   npx cap add android
//   npx cap sync android
//   npx cap open android

const config = {
  appId: 'app.netscope.local',
  appName: 'NetScope',
  webDir: 'dist',
  server: {
    // Use http scheme so local LAN router calls (e.g. 192.168.0.1) are not blocked as mixed content.
    // Do NOT expose sensitive admin traffic to untrusted public networks.
    androidScheme: 'http',
    cleartext: true,
  },
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#0c1017',
    },
  },
};

export default config;
