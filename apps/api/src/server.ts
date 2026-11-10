import { createApp } from "./app.js";
import { config } from "./config.js";

createApp().listen(config.PORT, () => {
  console.log(`Workflow API listening on port ${config.PORT}`);
});
