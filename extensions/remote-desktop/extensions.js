/**
 * obox extension lifecycle entrypoint for remote-desktop.chenzhi.
 * Loaded and unloaded by obox via activate(context, obox) and deactivate().
 */

let activeContext = null;

function activate(context, obox) {
  activeContext = context;
  context.logger.info("Activated extension remote-desktop.chenzhi");

  context.subscriptions.push(
    obox.commands.registerCommand("remoteDesktop.open", (launchMode) => {
      return obox.apps.open("remote-desktop", launchMode || "window");
    }),
  );

  return {
    extensionId: "remote-desktop.chenzhi",
    commands: ["remoteDesktop.open"],
    ready: true,
  };
}

function deactivate() {
  if (activeContext) {
    activeContext.logger.info("Deactivated extension remote-desktop.chenzhi");
    activeContext = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
