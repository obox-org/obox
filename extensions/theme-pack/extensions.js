/**
 * obox extension lifecycle entrypoint for theme-pack.community.
 * Loaded and unloaded by obox via activate(context, obox) and deactivate().
 */

let activeContext = null;

function activate(context, obox) {
  activeContext = context;
  context.logger.info("Activated extension theme-pack.community");

  context.subscriptions.push(
    obox.commands.registerCommand("themePack.applyTheme.nordicDusk", () => {
      obox.themes.setTheme("nordic-dusk");
    }),
  );
  context.subscriptions.push(
    obox.commands.registerCommand("themePack.applyTheme.solarizedLinen", () => {
      obox.themes.setTheme("solarized-linen");
    }),
  );
  context.subscriptions.push(
    obox.commands.registerCommand("themePack.applyTheme.midnightCarbon", () => {
      obox.themes.setTheme("midnight-carbon");
    }),
  );

  return {
    extensionId: "theme-pack.community",
    commands: ["themePack.applyTheme.nordicDusk", "themePack.applyTheme.solarizedLinen", "themePack.applyTheme.midnightCarbon"],
    ready: true,
  };
}

function deactivate() {
  if (activeContext) {
    activeContext.logger.info("Deactivated extension theme-pack.community");
    activeContext = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
