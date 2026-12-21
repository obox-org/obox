/**
 * obox extension lifecycle entrypoint for matplotlib-studio.pydata.
 * Loaded and unloaded by obox via activate(context, obox) and deactivate().
 */

let activeContext = null;

function activate(context, obox) {
  activeContext = context;
  context.logger.info("Activated extension matplotlib-studio.pydata");

  context.subscriptions.push(
    obox.commands.registerCommand("matplotlibStudio.open", (launchMode) => {
      return obox.apps.open("app.matplotlib-studio", launchMode || "embedded");
    }),
  );

  return {
    extensionId: "matplotlib-studio.pydata",
    commands: ["matplotlibStudio.open"],
    ready: true,
  };
}

function deactivate() {
  if (activeContext) {
    activeContext.logger.info("Deactivated extension matplotlib-studio.pydata");
    activeContext = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
