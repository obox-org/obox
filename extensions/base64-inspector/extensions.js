/**
 * obox extension lifecycle entrypoint for base64-inspector.community.
 * Loaded and unloaded by obox via activate(context, obox) and deactivate().
 */

let activeContext = null;

function activate(context, obox) {
  activeContext = context;
  context.logger.info("Activated extension base64-inspector.community");

  context.subscriptions.push(
    obox.commands.registerCommand("base64Inspector.open", (launchMode) => {
      return obox.apps.open("app.base64-inspector", launchMode);
    }),
  );

  return {
    extensionId: "base64-inspector.community",
    commands: ["base64Inspector.open"],
    ready: true,
  };
}

function deactivate() {
  if (activeContext) {
    activeContext.logger.info("Deactivated extension base64-inspector.community");
    activeContext = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
