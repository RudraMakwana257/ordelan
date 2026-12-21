import {
  applyDecorators,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpException,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBody,
  ApiHeader,
  ApiParam,
  ApiResponse,
} from "@nestjs/swagger";
import { RequireApplicationRole } from "../auth/auth.module.js";
import type { ApplicationRole, AuthRequest } from "../auth/auth.module.js";
import { BookingFailure } from "./staging-booking.port.js";
import {
  errorResponse,
  executionRequest,
  executionResponse,
  keyPattern,
  parseExecutionCommand,
  partnerJobsResponse,
} from "./staging-booking.wire.js";
import {
  ExecutionFailure,
  executionErrors,
  StagingExecutionPort,
} from "./staging-execution.port.js";
import type { ExecutionCommand } from "./staging-execution.port.js";

function executionRoute(role: ApplicationRole, ...statuses: number[]) {
  return applyDecorators(
    RequireApplicationRole(role),
    Header("Cache-Control", "no-store"),
    ApiBearerAuth(),
    ...[400, 401, 403, ...statuses, 503].map((status) =>
      ApiResponse({ status, schema: errorResponse(status, executionErrors) }),
    ),
  );
}
function executionMutation(role: ApplicationRole) {
  return applyDecorators(
    HttpCode(200),
    executionRoute(role, 404, 409),
    ApiParam({
      name: "bookingId",
      required: true,
      schema: { type: "string", format: "uuid" },
    }),
    ApiHeader({
      name: "Idempotency-Key",
      required: true,
      schema: { type: "string", pattern: keyPattern.source },
    }),
    ApiBody({ required: true, schema: executionRequest }),
    ApiResponse({ status: 200, schema: executionResponse }),
    ...[413, 415].map((status) =>
      ApiResponse({ status, schema: errorResponse(status) }),
    ),
  );
}
@Controller("v1")
export class StagingExecutionController {
  constructor(private readonly execution: StagingExecutionPort) {}

  @Get("partners/me/jobs")
  @executionRoute("partner")
  @ApiResponse({ status: 200, schema: partnerJobsResponse })
  listExecutionJobs(
    @Req() req: AuthRequest,
    @Query() query: Record<string, unknown>,
    @Body() body: unknown,
  ) {
    return this.run(req, (actor) => {
      if (body !== undefined || Object.keys(query).length !== 0)
        throw new ExecutionFailure("INVALID_REQUEST");
      return this.execution.list(actor);
    });
  }

  @Post("bookings/:bookingId/en-route")
  @executionMutation("partner")
  markExecutionEnRoute(
    @Req() req: AuthRequest,
    @Param("bookingId") id: string,
    @Body() body: unknown,
  ) {
    return this.advance(req, "en-route", id, body);
  }

  @Post("bookings/:bookingId/arrive")
  @executionMutation("partner")
  markExecutionArrived(
    @Req() req: AuthRequest,
    @Param("bookingId") id: string,
    @Body() body: unknown,
  ) {
    return this.advance(req, "arrive", id, body);
  }

  @Post("bookings/:bookingId/start")
  @executionMutation("partner")
  startExecution(
    @Req() req: AuthRequest,
    @Param("bookingId") id: string,
    @Body() body: unknown,
  ) {
    return this.advance(req, "start", id, body);
  }

  @Post("bookings/:bookingId/submit-completion")
  @executionMutation("partner")
  submitExecutionCompletion(
    @Req() req: AuthRequest,
    @Param("bookingId") id: string,
    @Body() body: unknown,
  ) {
    return this.advance(req, "submit-completion", id, body);
  }

  @Post("bookings/:bookingId/confirm-completion")
  @executionMutation("customer")
  confirmExecutionCompletion(
    @Req() req: AuthRequest,
    @Param("bookingId") id: string,
    @Body() body: unknown,
  ) {
    return this.advance(req, "confirm-completion", id, body);
  }

  private advance(
    req: AuthRequest,
    operation: ExecutionCommand,
    id: string,
    body: unknown,
  ) {
    return this.run(req, (actor) =>
      this.execution.advance(
        actor,
        operation,
        parseExecutionCommand(id, body, req.headers["idempotency-key"]),
      ),
    );
  }
  private async run<T>(
    req: AuthRequest,
    action: (actor: string) => Promise<T>,
  ) {
    try {
      if (!req.actor) throw new ExecutionFailure("UNAUTHENTICATED");
      return await action(req.actor.userId);
    } catch (cause) {
      const known =
        cause instanceof ExecutionFailure || cause instanceof BookingFailure;
      if (!known)
        console.error(
          JSON.stringify({
            event: "staging_execution_unavailable",
            requestId: req.id,
          }),
        );
      const code = known ? cause.code : "SERVICE_UNAVAILABLE";
      const [status, message] = executionErrors[code];
      throw new HttpException(
        { error: { code, message, requestId: req.id } },
        status,
      );
    }
  }
}
