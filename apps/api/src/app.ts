import "reflect-metadata";
import { randomUUID } from "node:crypto";
import {
  Controller,
  Get,
  Header,
  HttpException,
  Module,
  Req,
  Injectable,
} from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { ApiOkResponse, ApiOperation, ApiResponse } from "@nestjs/swagger";
import type { OnApplicationShutdown } from "@nestjs/common";
import { Pool } from "pg";

export function createApiAdapter() {
  const adapter = new FastifyAdapter({
    requestIdHeader: false,
    genReqId: () => randomUUID(),
  });

  adapter.getInstance().addHook("onResponse", (request, reply, done) => {
    console.info(
      JSON.stringify({
        event: "http_request_completed",
        requestId: request.id,
        method: request.method,
        route: request.routeOptions.url ?? null,
        statusCode: reply.statusCode,
        durationMs: reply.elapsedTime,
      }),
    );
    done();
  });

  return adapter;
}

@Injectable()
export class DatabaseProbe implements OnApplicationShutdown {
  private pendingCheck: Promise<void> | undefined;
  private shutdown: Promise<void> | undefined;
  private readonly pool = new Pool({
    max: 1,
    connectionTimeoutMillis: 1000,
    statement_timeout: 1000,
    query_timeout: 1200,
  });

  constructor() {
    this.pool.on("error", () => {
      console.error(JSON.stringify({ event: "database_probe_pool_error" }));
    });
  }

  check(): Promise<void> {
    // Share the result only while PostgreSQL is answering this check.
    this.pendingCheck ??= this.checkIdentity().finally(() => {
      this.pendingCheck = undefined;
    });
    return this.pendingCheck;
  }

  private async checkIdentity() {
    const result = await this.pool.query<{ ready: boolean }>(
      `SELECT current_database() = $1
          AND session_user = $2
          AND current_user = $2 AS ready`,
      ["ordelan_local", "ordelan_probe"],
    );

    if (result.rows[0]?.ready !== true) {
      throw new Error("Unexpected database probe identity");
    }
  }

  onApplicationShutdown(signal?: string): Promise<void> {
    // Startup cleanup and a shutdown signal can both reach this hook.
    this.shutdown ??= this.pool.end().then(() => {
      if (signal) {
        console.info(
          JSON.stringify({ event: "database_probe_pool_closed", signal }),
        );
      }
    });
    return this.shutdown;
  }
}

@Controller("health")
class HealthController {
  constructor(private readonly database: DatabaseProbe) {}

  @Get("live")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Process liveness" })
  @ApiOkResponse({
    description: "The API process is running.",
    schema: {
      type: "object",
      required: ["status"],
      properties: { status: { type: "string", enum: ["ok"] } },
    },
  })
  live() {
    return { status: "ok" };
  }

  @Get("ready")
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Database readiness" })
  @ApiOkResponse({
    description: "The local database probe is ready.",
    schema: {
      type: "object",
      required: ["status"],
      properties: { status: { type: "string", enum: ["ok"] } },
    },
  })
  @ApiResponse({
    status: 503,
    description: "The service or its required database is unavailable.",
    schema: {
      type: "object",
      required: ["error"],
      properties: {
        error: {
          type: "object",
          required: ["code", "message", "requestId"],
          properties: {
            code: { type: "string", enum: ["SERVICE_UNAVAILABLE"] },
            message: { type: "string", enum: ["Service is unavailable"] },
            requestId: { type: "string" },
          },
        },
      },
    },
  })
  async ready(@Req() request: { id: string }) {
    try {
      await this.database.check();
      return { status: "ok" };
    } catch {
      console.error(
        JSON.stringify({
          event: "database_readiness_failed",
          requestId: request.id,
        }),
      );
      throw new HttpException(
        {
          error: {
            code: "SERVICE_UNAVAILABLE",
            message: "Service is unavailable",
            requestId: request.id,
          },
        },
        503,
      );
    }
  }
}

@Module({ controllers: [HealthController], providers: [DatabaseProbe] })
export class AppModule {}
