module.exports = {
  expo: {
    name: 'VYMERA',
    slug: 'vymera',
    owner: 'alphabetin-consulting-and-it-services-private-limited',
    version: '1.2.109',
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'light',
    assetBundlePatterns: ['**/*'],
    extra: {
      apiUrl: 'https://api.vymera.app/api',
      eas: {
        projectId: '661721ab-821b-4f1f-ac61-ed5571de7bc5',
      },
    },
    ios: {
      supportsTablet: true,
      bundleIdentifier: 'com.vymera.app',
      buildNumber: '1',
      infoPlist: {
        NSCameraUsageDescription:
          'Allow Vymera to access your camera for video calls and profile pictures',
        NSMicrophoneUsageDescription:
          'Allow Vymera to access your microphone for voice calls and voice messages',
        NSPhotoLibraryUsageDescription:
          'Allow Vymera to access your photo library for sharing images and videos',
        NSPhotoLibraryAddUsageDescription:
          'Allow Vymera to save photos and videos to your library',
        NSContactsUsageDescription:
          'Vymera shows the contacts saved on this phone so you can message or invite them. Phone numbers are used only to see who already uses Vymera.',
      },
    },
    android: {
      package: 'com.vymera.app',
      versionCode: 121,
      permissions: [
        'CAMERA',
        'RECORD_AUDIO',
        'READ_EXTERNAL_STORAGE',
        'WRITE_EXTERNAL_STORAGE',
        'INTERNET',
        'VIBRATE',
        'READ_PHONE_STATE',
        'READ_PHONE_NUMBERS',
        'READ_CONTACTS',
        'WRITE_CONTACTS',
        'MODIFY_AUDIO_SETTINGS',
        'ACCESS_FINE_LOCATION',
        'ACCESS_COARSE_LOCATION',
        'BLUETOOTH_CONNECT',
      ],
    },
    web: {},
  },
};
