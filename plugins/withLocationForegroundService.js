const { withAndroidManifest } = require("@expo/config-plugins");

module.exports = function withLocationForegroundService(config) {
  return withAndroidManifest(config, (config) => {
    const app = config.modResults.manifest.application[0];

    const alreadyAdded = (app.service || []).some(
      (s) => s.$?.["android:name"]?.includes("TaskService")
    );

    if (!alreadyAdded) {
      if (!app.service) app.service = [];
      app.service.push({
        $: {
          "android:name": "host.exp.exponent.modules.api.location.TaskService",
          "android:foregroundServiceType": "location",
          "android:exported": "false",
        },
      });
    }

    return config;
  });
};