const { withAndroidManifest } = require('@expo/config-plugins');

module.exports = function withFirebaseMessagingFix(config) {
  return withAndroidManifest(config, (config) => {
    const manifest = config.modResults;
    const app = manifest.manifest.application[0];

    if (app['meta-data']) {
      app['meta-data'] = app['meta-data'].map((meta) => {
        if (meta.$['android:name'] === 'com.google.firebase.messaging.default_notification_color') {
          meta.$['tools:replace'] = 'android:resource';
        }
        return meta;
      });
    }

    // Make sure tools namespace is declared
    manifest.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';

    return config;
  });
};