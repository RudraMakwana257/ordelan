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
try {
  await app.listen(port, "127.0.0.1");
} catch (listenError) {
  try {
    await app.close();
  } catch (closeError) {
    throw new AggregateError(
      [listenError, closeError],
      "API listener startup and cleanup failed",
      { cause: closeError },
    );
  }
  console.error(JSON.stringify({ event: "api.listen_failed", port }));
  throw listenError;
}
console.info(JSON.stringify({ event: "api.started", url: await app.getUrl() }));
