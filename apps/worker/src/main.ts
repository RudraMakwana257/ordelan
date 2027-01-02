import "reflect-metadata";
import { createServer } from "node:http";
import { Injectable, Module } from "@nestjs/common";
import type { OnApplicationShutdown, OnModuleInit } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

const healthHost = "127.0.0.1";

function resolveHealthPort(value: string | undefined): number {
  if (value === undefined) return 3003;
  if (!/^\d{1,5}$/.test(value) || Number(value) > 65535) {
    throw new Error(
      "ORDELAN_WORKER_HEALTH_PORT must be an integer from 0 to 65535",
    );
  }
  return Number(value);
}

@Injectable()
class WorkerLifecycle implements OnModuleInit, OnApplicationShutdown {
  private readonly healthServer = createServer((request, response) => {
    response.setHeader("Cache-Control", "no-store");
    const path = request.url?.split("?", 1)[0];
    if (path !== "/health/live") {
      response.writeHead(404).end();
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    response
      .writeHead(200, {
        "Content-Type": "application/json",
      })
      .end(
        request.method === "HEAD"
          ? undefined
          : JSON.stringify({ status: "ok" }),
      );
  });

  async onModuleInit() {
    const port = resolveHealthPort(process.env.ORDELAN_WORKER_HEALTH_PORT);
    await new Promise<void>((resolve, reject) => {
      this.healthServer.once("error", reject);
      this.healthServer.listen(port, healthHost, () => {
        this.healthServer.off("error", reject);
        resolve();
      });
    });
  }

  get healthPort(): number {
    const address = this.healthServer.address();
    if (address === null || typeof address === "string") {
      throw new Error("The worker health listener has no TCP address");
    }
    return address.port;
  }

  async onApplicationShutdown(signal?: string) {
    await new Promise<void>((resolve, reject) => {
      this.healthServer.close((error) => {
        if (error) reject(error);
        else resolve();
      });
      // Health requests carry no work to drain. An open connection must not delay shutdown.
      this.healthServer.closeAllConnections();
    });
    console.info(JSON.stringify({ event: "worker.stopped", signal }));
  }
}

@Module({ providers: [WorkerLifecycle] })
class WorkerModule {}

const worker = await NestFactory.createApplicationContext(WorkerModule);
worker.enableShutdownHooks();
console.info(
  JSON.stringify({
    event: "worker.started",
    healthPort: worker.get(WorkerLifecycle).healthPort,
  }),
);
