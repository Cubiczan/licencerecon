import { loadCorpusFromDirectory } from "./corpus.js";
import { App } from "./app.js";
import { MemoryAudit } from "./audit.js";
import { resolveMode } from "./clerk/mode.js";
import { createServer } from "./http.js";
import { generatedDir, modelId } from "./paths.js";

const port = Number(process.env.PORT ?? 4173);
const mode = await resolveMode();
const directory = generatedDir();
const app = new App(
  async () => loadCorpusFromDirectory(directory),
  mode,
  new MemoryAudit(),
);
await app.init();

const server = createServer(app);
server.listen(port, "127.0.0.1", () => {
  process.stdout.write(
    `LicenceRecon listening on http://127.0.0.1:${port} (${mode}, model ${modelId()}, corpus ${directory})\n`,
  );
});
