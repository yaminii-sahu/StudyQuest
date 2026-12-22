import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.studyquest.mobile',
  appName: 'StudyQuest',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      launchAutoHide: true,
      backgroundColor: '#1F4A37',
      showSpinner: false,
    },
    LocalNotifications: {
      iconColor: '#1F4A37',
    },
  },
};

export default config;
