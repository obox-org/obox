/**
 * obox extension lifecycle entrypoint for apps.obox.
 * Loaded and unloaded by obox via activate(context, obox) and deactivate().
 */

let activeContext = null;

function activate(context, obox) {
  activeContext = context;
  context.logger.info("Activated extension apps.obox");

  context.subscriptions.push(
    obox.commands.registerCommand("apps.openView", () => {
      return obox.commands.executeCommand("obox.openView", "apps");
    }),
  );

  return {
    extensionId: "apps.obox",
    commands: ["apps.openView"],
    ready: true,
  };
}

function deactivate() {
  if (activeContext) {
    activeContext.logger.info("Deactivated extension apps.obox");
    activeContext = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
