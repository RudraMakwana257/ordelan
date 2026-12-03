import "reflect-metadata";
import { Injectable, Module } from "@nestjs/common";
import type { OnApplicationShutdown } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";

@Injectable()
class WorkerLifecycle implements OnApplicationShutdown {
  private readonly keepAlive = setInterval(() => {}, 60_000);

  onApplicationShutdown(signal?: string) {
    clearInterval(this.keepAlive);
    console.info(JSON.stringify({ event: "worker.stopped", signal }));
  }
}

@Module({ providers: [WorkerLifecycle] })
class WorkerModule {}

const worker = await NestFactory.createApplicationContext(WorkerModule);
worker.enableShutdownHooks();
console.info(JSON.stringify({ event: "worker.started" }));
