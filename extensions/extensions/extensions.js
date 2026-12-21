/**
 * obox extension lifecycle entrypoint for extensions.obox.
 * Loaded and unloaded by obox via activate(context, obox) and deactivate().
 */

let activeContext = null;

function activate(context, obox) {
  activeContext = context;
  context.logger.info("Activated extension extensions.obox");

  context.subscriptions.push(
    obox.commands.registerCommand("extensions.openView", () => {
      return obox.commands.executeCommand("obox.openView", "extensions");
    }),
  );

  return {
    extensionId: "extensions.obox",
    commands: ["extensions.openView"],
    ready: true,
  };
}

function deactivate() {
  if (activeContext) {
    activeContext.logger.info("Deactivated extension extensions.obox");
    activeContext = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
