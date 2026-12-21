/**
 * obox extension lifecycle entrypoint for http-reference.nettools.
 * Loaded and unloaded by obox via activate(context, obox) and deactivate().
 */

let activeContext = null;

function activate(context, obox) {
  activeContext = context;
  context.logger.info("Activated extension http-reference.nettools");

  context.subscriptions.push(
    obox.commands.registerCommand("httpReference.open", (launchMode) => {
      return obox.apps.open("app.http-reference", launchMode);
    }),
  );

  return {
    extensionId: "http-reference.nettools",
    commands: ["httpReference.open"],
    ready: true,
  };
}

function deactivate() {
  if (activeContext) {
    activeContext.logger.info("Deactivated extension http-reference.nettools");
    activeContext = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
