import { registerHooks } from "node:module";

// Node's type stripping requires explicit extensions for the game's extensionless relative imports.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && !specifier.endsWith(".ts") && context.parentURL?.includes("/games/polygone-wrong/")) {
      return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  },
});
