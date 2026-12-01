import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'org.microflow.app',
  appName: 'MicroFlow',
  webDir: '../web-shell/dist',
  android: { allowMixedContent: false, captureInput: true, webContentsDebuggingEnabled: false, backgroundColor: '#075B62' },
  plugins: {
    SplashScreen: { launchShowDuration: 3000, launchAutoHide: false, backgroundColor: '#075B62', androidScaleType: 'CENTER_CROP', showSpinner: false },
    CapacitorSQLite: { androidIsEncryption: false, androidBiometric: { biometricAuth: false } },
  },
};
export default config;
