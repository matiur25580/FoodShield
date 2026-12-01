import { app } from "./app.js";
import { connectDatabase } from "./config/database.js";
import { env } from "./config/env.js";

async function start(): Promise<void> {
  try {
    await connectDatabase();
    app.listen(env.PORT, () => {
      console.info(`FoodShield API listening on port ${env.PORT}`);
    });
  } catch (error) {
    console.error("Unable to start FoodShield API", error);
    process.exitCode = 1;
  }
}

void start();