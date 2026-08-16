import { createServer } from "./index";
import { config, useMock } from "./config";

createServer().then((app) => {
  app.listen(config.port, () => {
    const mode = useMock ? "mock (no key, no cost)" : `anthropic (${config.model})`;
    console.log(`claude-production-starter listening on :${config.port} - provider: ${mode}`);
  });
});
