import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.js";

export async function createOpenApiDocument() {
  const app = await NestFactory.create(AppModule, new FastifyAdapter(), {
    logger: false,
    abortOnError: false,
  });
  try {
    await app.init();
    const config = new DocumentBuilder()
      .setTitle("Ordelan health API")
      .setVersion("0.1.0")
      .build();
    return SwaggerModule.createDocument(app, config, {
      operationIdFactory: (_controller, method) => method,
    });
  } finally {
    await app.close();
  }
}
