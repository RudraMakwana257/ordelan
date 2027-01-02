import {
  Body,
  Controller,
  Get,
  Header,
  HttpException,
  Query,
  Req,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiResponse } from "@nestjs/swagger";
import { RequireApplicationRole } from "../auth/auth.module.js";
import type { AuthRequest } from "../auth/auth.module.js";
import { FounderQueuePort } from "./isolated-founder-queue.js";
import { errorResponse } from "./staging-booking.wire.js";
import { DispatchFailure, dispatchErrors } from "./staging-dispatch.port.js";

const time = { type: "string", format: "date-time" } as const;
const requestProperties = {
  bookingId: { type: "string", format: "uuid" },
  bookingVersion: { type: "integer", minimum: 1 },
  startAt: time,
  endAt: time,
  confirmationDeadline: time,
} as const;

@Controller("v1")
export class StagingFounderQueueController {
  constructor(private readonly queue: FounderQueuePort) {}

  @Get("admin/bookings/pending")
  @RequireApplicationRole("admin")
  @Header("Cache-Control", "no-store")
  @ApiBearerAuth()
  @ApiOperation({
    summary: "List pending synthetic requests for the test founder",
  })
  @ApiResponse({
    status: 200,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["requests"],
      properties: {
        requests: {
          type: "array",
          maxItems: 20,
          items: {
            type: "object",
            additionalProperties: false,
            required: Object.keys(requestProperties),
            properties: requestProperties,
          },
        },
      },
    },
  })
  @ApiResponse({ status: 400, schema: errorResponse(400, dispatchErrors) })
  @ApiResponse({ status: 401, schema: errorResponse(401, dispatchErrors) })
  @ApiResponse({ status: 403, schema: errorResponse(403, dispatchErrors) })
  @ApiResponse({ status: 503, schema: errorResponse(503, dispatchErrors) })
  async listPendingSyntheticFounderRequests(
    @Req() req: AuthRequest,
    @Query() query: Record<string, unknown>,
    @Body() body: unknown,
  ) {
    try {
      if (!req.actor) throw new DispatchFailure("UNAUTHENTICATED");
      if (body !== undefined || Object.keys(query).length !== 0)
        throw new DispatchFailure("INVALID_REQUEST");
      return await this.queue.list(req.actor.userId);
    } catch (cause) {
      const code =
        cause instanceof DispatchFailure ? cause.code : "SERVICE_UNAVAILABLE";
      if (code === "SERVICE_UNAVAILABLE")
        console.error(
          JSON.stringify({
            event: "staging_founder_queue_unavailable",
            requestId: req.id,
          }),
        );
      const [status, message] = dispatchErrors[code];
      throw new HttpException(
        { error: { code, message, requestId: req.id } },
        status,
      );
    }
  }
}
