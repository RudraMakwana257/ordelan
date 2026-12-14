import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule, createApiAdapter } from "./app.js";

const app = await NestFactory.create(AppModule, createApiAdapter());
app.enableShutdownHooks();
await app.listen(3002, "127.0.0.1");
