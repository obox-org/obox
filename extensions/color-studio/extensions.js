/**
 * obox extension lifecycle entrypoint for color-studio.studio.
 * Loaded and unloaded by obox via activate(context, obox) and deactivate().
 */

let activeContext = null;

function activate(context, obox) {
  activeContext = context;
  context.logger.info("Activated extension color-studio.studio");

  context.subscriptions.push(
    obox.commands.registerCommand("colorStudio.open", (launchMode) => {
      return obox.apps.open("app.color-studio", launchMode);
    }),
  );

  return {
    extensionId: "color-studio.studio",
    commands: ["colorStudio.open"],
    ready: true,
  };
}

function deactivate() {
  if (activeContext) {
    activeContext.logger.info("Deactivated extension color-studio.studio");
    activeContext = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
