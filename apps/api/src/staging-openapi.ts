import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { FounderQueuePort } from "./booking/isolated-founder-queue.js";
import { StagingBookingModule } from "./booking/staging-booking.module.js";
import { StagingBookingPort } from "./booking/staging-booking.port.js";
import { StagingExecutionPort } from "./booking/staging-execution.port.js";
import { StagingDispatchPort } from "./booking/staging-dispatch.port.js";

function notAvailable(): never {
  throw new Error("OpenAPI generation has no runtime booking services");
}

class DocumentationBooking extends StagingBookingPort {
  quote = notAvailable;
  request = notAvailable;
  read = notAvailable;
}

class DocumentationDispatch extends StagingDispatchPort {
  offer = notAvailable;
  list = notAvailable;
  accept = notAvailable;
}

class DocumentationFounderQueue extends FounderQueuePort {
  list = notAvailable;
}

class DocumentationExecution extends StagingExecutionPort {
  list = notAvailable;
  advance = notAvailable;
}

@Module({
  imports: [
    StagingBookingModule.register(
      {
        supabaseUrl: "https://openapi.invalid",
        trustedState: { lookup: notAvailable },
        fetchJwks: notAvailable,
      },
      new DocumentationBooking(),
      new DocumentationDispatch(),
      new DocumentationFounderQueue(),
      new DocumentationExecution(),
    ),
  ],
})
class StagingDocumentationModule {}

export async function createStagingOpenApiDocument() {
  const app = await NestFactory.create(
    StagingDocumentationModule,
    new FastifyAdapter(),
    { logger: false, abortOnError: false },
  );
  let document: ReturnType<typeof SwaggerModule.createDocument>;
  try {
    await app.init();
    document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle("Ordelan isolated staging booking API")
        .setVersion("0.1.0")
        .addBearerAuth()
        .build(),
      { operationIdFactory: (_controller, method) => method },
    );
  } catch (generationError) {
    try {
      await app.close();
    } catch (closeError) {
      throw new AggregateError(
        [generationError, closeError],
        "Staging OpenAPI generation and cleanup failed",
        { cause: generationError },
      );
    }
    throw generationError;
  }
  await app.close();
  return document;
}
