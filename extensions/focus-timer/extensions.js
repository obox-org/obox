/**
 * obox extension lifecycle entrypoint for focus-timer.focuslab.
 * Loaded and unloaded by obox via activate(context, obox) and deactivate().
 */

let activeContext = null;

function activate(context, obox) {
  activeContext = context;
  context.logger.info("Activated extension focus-timer.focuslab");

  context.subscriptions.push(
    obox.commands.registerCommand("focusTimer.open", (launchMode) => {
      return obox.apps.open("app.focus-timer", launchMode);
    }),
  );

  return {
    extensionId: "focus-timer.focuslab",
    commands: ["focusTimer.open"],
    ready: true,
  };
}

function deactivate() {
  if (activeContext) {
    activeContext.logger.info("Deactivated extension focus-timer.focuslab");
    activeContext = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
