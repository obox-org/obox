/**
 * obox extension lifecycle entrypoint for settings.obox.
 * Loaded and unloaded by obox via activate(context, obox) and deactivate().
 */

let activeContext = null;

function activate(context, obox) {
  activeContext = context;
  context.logger.info("Activated extension settings.obox");

  context.subscriptions.push(
    obox.commands.registerCommand("settings.openView", () => {
      return obox.commands.executeCommand("obox.openView", "settings");
    }),
  );
  context.subscriptions.push(
    obox.commands.registerCommand("settings.applyTheme.obsidianSlate", () => {
      obox.themes.setTheme("obsidian-slate");
    }),
  );
  context.subscriptions.push(
    obox.commands.registerCommand("settings.applyTheme.paperStudio", () => {
      obox.themes.setTheme("paper-studio");
    }),
  );

  return {
    extensionId: "settings.obox",
    commands: ["settings.openView", "settings.applyTheme.obsidianSlate", "settings.applyTheme.paperStudio"],
    ready: true,
  };
}

function deactivate() {
  if (activeContext) {
    activeContext.logger.info("Deactivated extension settings.obox");
    activeContext = null;
  }
}

module.exports = {
  activate,
  deactivate,
};
