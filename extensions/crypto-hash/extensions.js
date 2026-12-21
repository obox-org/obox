/**
 * obox extension lifecycle entrypoint for crypto-hash.community.
 * Loaded and unloaded by obox via activate(context, obox) and deactivate().
 */

let activeContext = null;

function activate(context, obox) {
  activeContext = context;
  context.logger.info("Activated extension crypto-hash.community");

  context.subscriptions.push(
    obox.commands.registerCommand("cryptoHash.open", (launchMode) => {
      return obox.apps.open("app.crypto-hash", launchMode);
    }),
  );

  return {
    extensionId: "crypto-hash.community",
    commands: ["cryptoHash.open"],
    ready: true,
  };
}

function deactivate() {
  if (activeContext) {
    activeContext.logger.info("Deactivated extension crypto-hash.community");
    activeContext = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
