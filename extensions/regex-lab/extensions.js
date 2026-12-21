/**
 * obox extension lifecycle entrypoint for regex-lab.community.
 * Loaded and unloaded by obox via activate(context, obox) and deactivate().
 */

let activeContext = null;

function activate(context, obox) {
  activeContext = context;
  context.logger.info("Activated extension regex-lab.community");

  context.subscriptions.push(
    obox.commands.registerCommand("regexLab.open", (launchMode) => {
      return obox.apps.open("app.regex-lab", launchMode);
    }),
  );

  return {
    extensionId: "regex-lab.community",
    commands: ["regexLab.open"],
    ready: true,
  };
}

function deactivate() {
  if (activeContext) {
    activeContext.logger.info("Deactivated extension regex-lab.community");
    activeContext = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
