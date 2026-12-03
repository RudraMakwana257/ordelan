import "reflect-metadata";
import {
  Controller,
  Get,
  HttpException,
  Module,
  Req,
  Injectable,
} from "@nestjs/common";
import type { OnApplicationShutdown } from "@nestjs/common";
import { Pool } from "pg";

@Injectable()
export class DatabaseProbe implements OnApplicationShutdown {
  private readonly pool = new Pool({
    max: 1,
    connectionTimeoutMillis: 1000,
    statement_timeout: 1000,
    query_timeout: 1200,
  });

  constructor() {
    this.pool.on("error", () =>
      console.error("Database health connection closed unexpectedly"),
    );
  }

  async check() {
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

  async onApplicationShutdown() {
    await this.pool.end();
  }
}

@Controller("health")
class HealthController {
  constructor(private readonly database: DatabaseProbe) {}

  @Get("live")
  live() {
    return { status: "ok" };
  }

  @Get("ready")
  async ready(@Req() request: { id: string }) {
    try {
      await this.database.check();
      return { status: "ok" };
    } catch {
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
