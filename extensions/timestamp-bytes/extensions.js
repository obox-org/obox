/**
 * obox extension lifecycle entrypoint for timestamp-bytes.community.
 * Loaded and unloaded by obox via activate(context, obox) and deactivate().
 */

let activeContext = null;

function activate(context, obox) {
  activeContext = context;
  context.logger.info("Activated extension timestamp-bytes.community");

  context.subscriptions.push(
    obox.commands.registerCommand("timestampBytes.open", (launchMode) => {
      return obox.apps.open("app.timestamp-bytes", launchMode);
    }),
  );

  return {
    extensionId: "timestamp-bytes.community",
    commands: ["timestampBytes.open"],
    ready: true,
  };
}

function deactivate() {
  if (activeContext) {
    activeContext.logger.info("Deactivated extension timestamp-bytes.community");
    activeContext = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
