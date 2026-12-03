import "reflect-metadata";
import {
  Controller,
  Get,
  HttpException,
  Module,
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
    await this.pool.query("SELECT 1");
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
  async ready() {
    try {
      await this.database.check();
      return { status: "ok" };
    } catch {
      throw new HttpException({ status: "unavailable" }, 503);
    }
  }
}

@Module({ controllers: [HealthController], providers: [DatabaseProbe] })
export class AppModule {}
