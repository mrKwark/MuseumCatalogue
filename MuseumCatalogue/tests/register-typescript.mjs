// Node 26 strips TypeScript; resolve the existing extensionless source imports.
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && context.parentURL) {
      const candidate = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(candidate)) return nextResolve(candidate.href, context);
    }
    return nextResolve(specifier, context);
  },
});
