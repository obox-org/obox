/**
 * obox extension lifecycle entrypoint for emerald-night-theme.community.
 * Loaded and unloaded by obox via activate(context, obox) and deactivate().
 */

let activeContext = null;

function activate(context, obox) {
  activeContext = context;
  context.logger.info("Activated extension emerald-night-theme.community");

  context.subscriptions.push(
    obox.commands.registerCommand("emeraldNightTheme.applyTheme.emeraldNight", () => {
      obox.themes.setTheme("emerald-night");
    }),
  );

  return {
    extensionId: "emerald-night-theme.community",
    commands: ["emeraldNightTheme.applyTheme.emeraldNight"],
    ready: true,
  };
}

function deactivate() {
  if (activeContext) {
    activeContext.logger.info("Deactivated extension emerald-night-theme.community");
    activeContext = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
