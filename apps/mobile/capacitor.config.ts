import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'org.microflow.app',
  appName: 'MicroFlow',
  webDir: '../web-shell/dist',
  android: { allowMixedContent: false, captureInput: true, webContentsDebuggingEnabled: false, backgroundColor: '#0F6CBD' },
  plugins: {
    SplashScreen: { launchShowDuration: 3000, launchAutoHide: false, backgroundColor: '#0F6CBD', androidScaleType: 'CENTER_CROP', showSpinner: false },
    CapacitorSQLite: { androidIsEncryption: false, androidBiometric: { biometricAuth: false } },
  },
};
export default config;
