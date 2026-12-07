import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { AppModule, requestIdOptions } from "./app.js";

const app = await NestFactory.create(
  AppModule,
  new FastifyAdapter(requestIdOptions),
);
app.enableShutdownHooks();
await app.listen(3002, "127.0.0.1");
