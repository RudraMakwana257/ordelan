import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule, createApiAdapter } from "./app.js";

const requestedPort = process.env.ORDELAN_API_PORT;
const port = requestedPort === undefined ? 3002 : Number(requestedPort);
if (
  requestedPort !== undefined &&
  (!/^\d{1,5}$/.test(requestedPort) || port > 65535)
) {
  throw new Error("ORDELAN_API_PORT must be an integer from 0 to 65535");
}

const app = await NestFactory.create(AppModule, createApiAdapter());
app.enableShutdownHooks();
let url: string;
try {
  await app.listen(port, "127.0.0.1");
  url = await app.getUrl();
} catch (startupError) {
  try {
    await app.close();
  } catch (closeError) {
    throw new AggregateError(
      [startupError, closeError],
      "API listener startup and cleanup failed",
      { cause: closeError },
    );
  }
  console.error(JSON.stringify({ event: "api.listen_failed", port }));
  throw startupError;
}
console.info(JSON.stringify({ event: "api.started", url }));
