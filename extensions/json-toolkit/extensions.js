/**
 * obox extension lifecycle entrypoint for json-toolkit.community.
 * Loaded and unloaded by obox via activate(context, obox) and deactivate().
 */

let activeContext = null;

function activate(context, obox) {
  activeContext = context;
  context.logger.info("Activated extension json-toolkit.community");

  context.subscriptions.push(
    obox.commands.registerCommand("jsonToolkit.open", (launchMode) => {
      return obox.apps.open("app.json-toolkit", launchMode);
    }),
  );

  return {
    extensionId: "json-toolkit.community",
    commands: ["jsonToolkit.open"],
    ready: true,
  };
}

function deactivate() {
  if (activeContext) {
    activeContext.logger.info("Deactivated extension json-toolkit.community");
    activeContext = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
