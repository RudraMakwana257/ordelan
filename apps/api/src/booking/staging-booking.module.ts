import {
  applyDecorators,
  Catch,
  Body,
  Controller,
  Get,
  Header,
  HttpException,
  Module,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { ArgumentsHost, DynamicModule } from "@nestjs/common";
import { APP_FILTER, BaseExceptionFilter, HttpAdapterHost } from "@nestjs/core";
import {
  ApiBearerAuth,
  ApiBody,
  ApiHeader,
  ApiParam,
  ApiResponse,
} from "@nestjs/swagger";
import { AuthModule, RequireApplicationRole } from "../auth/auth.module.js";
import type { AuthRequest } from "../auth/auth.module.js";
import {
  BookingFailure,
  StagingBookingPort,
  bookingErrors,
} from "./staging-booking.port.js";
import {
  bookingRequest,
  bookingResponse,
  currentBookingResponse,
  errorResponse,
  isTransportRejection,
  parserErrorMessages,
  keyPattern,
  parseBooking,
  parseId,
  parseQuote,
  quoteRequest,
  quoteResponse,
} from "./staging-booking.wire.js";

import { FounderQueuePort } from "./isolated-founder-queue.js";
import { StagingFounderQueueController } from "./staging-founder-queue.controller.js";
import { StagingDispatchController } from "./staging-dispatch.controller.js";
import { StagingExecutionController } from "./staging-execution.controller.js";
import { StagingExecutionPort } from "./staging-execution.port.js";
import { StagingDispatchPort } from "./staging-dispatch.port.js";

function stagingCustomer() {
  return applyDecorators(
    RequireApplicationRole("customer"),
    Header("Cache-Control", "no-store"),
    ApiBearerAuth(),
    ...[400, 401, 403, 404, 409, 503].map((status) =>
      ApiResponse({ status, schema: errorResponse(status) }),
    ),
  );
}

function documentPostTransportErrors() {
  return applyDecorators(
    ...([413, 415] as const).map((status) =>
      ApiResponse({
        status,
        description: parserErrorMessages[status],
        schema: errorResponse(status),
      }),
    ),
  );
}

// Fastify can reject a request before the route guard or handler runs.
@Catch()
class StagingRequestFilter extends BaseExceptionFilter {
  constructor(private readonly adapter: HttpAdapterHost) {
    super(adapter.httpAdapter);
  }

  override catch(exception: unknown, host: ArgumentsHost) {
    const status =
      exception instanceof HttpException &&
      typeof exception.getResponse() === "string"
        ? exception.getStatus()
        : exception instanceof Error && "statusCode" in exception
          ? exception.statusCode
          : undefined;
    if (status !== 400 && !isTransportRejection(status)) {
      super.catch(exception, host);
      return;
    }
    const context = host.switchToHttp();
    const { id } = context.getRequest<AuthRequest>();
    const message =
      status === 400
        ? bookingErrors.INVALID_REQUEST[1]
        : parserErrorMessages[status];
    const response = context.getResponse();
    this.adapter.httpAdapter.setHeader(response, "Cache-Control", "no-store");
    this.adapter.httpAdapter.reply(
      response,
      { error: { code: "INVALID_REQUEST", message, requestId: id } },
      status,
    );
  }
}

@Controller("v1")
class StagingBookingController {
  constructor(private readonly booking: StagingBookingPort) {}

  @Post("quotes")
  @stagingCustomer()
  @documentPostTransportErrors()
  @ApiBody({ required: true, schema: quoteRequest })
  @ApiResponse({ status: 201, schema: quoteResponse })
  createStagingQuote(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.run(req, (id) => this.booking.quote(id, parseQuote(body)));
  }

  @Post("bookings")
  @stagingCustomer()
  @documentPostTransportErrors()
  @ApiHeader({
    name: "Idempotency-Key",
    required: true,
    schema: { type: "string", pattern: keyPattern.source },
  })
  @ApiBody({ required: true, schema: bookingRequest })
  @ApiResponse({ status: 201, schema: bookingResponse })
  createStagingBooking(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.run(req, (id) => {
      const { key, input } = parseBooking(body, req.headers["idempotency-key"]);
      return this.booking.request(id, key, input);
    });
  }

  @Get("bookings/:id")
  @stagingCustomer()
  @ApiParam({
    name: "id",
    required: true,
    schema: { type: "string", format: "uuid" },
  })
  @ApiResponse({ status: 200, schema: currentBookingResponse })
  readStagingBooking(
    @Req() req: AuthRequest,
    @Param("id") rawId: string,
    @Body() body: unknown,
    @Query() query: Record<string, unknown>,
  ) {
    return this.run(req, (id) => {
      if (body !== undefined || Object.keys(query).length !== 0)
        throw new BookingFailure("INVALID_REQUEST");
      return this.booking.read(id, parseId(rawId));
    });
  }

  private async run<T>(
    req: AuthRequest,
    action: (customerId: string) => Promise<T>,
  ) {
    try {
      if (!req.actor) throw new BookingFailure("UNAUTHENTICATED");
      return await action(req.actor.userId);
    } catch (cause) {
      const code =
        cause instanceof BookingFailure ? cause.code : "SERVICE_UNAVAILABLE";
      if (!(cause instanceof BookingFailure)) {
        console.error(
          JSON.stringify({
            event: "staging_booking_unavailable",
            requestId: req.id,
          }),
        );
      }
      const [status, message] = bookingErrors[code];
      throw new HttpException(
        { error: { code, message, requestId: req.id } },
        status,
      );
    }
  }
}

@Module({})
export class StagingBookingModule {
  static register(
    auth: Parameters<typeof AuthModule.register>[0],
    booking: StagingBookingPort,
    dispatch?: StagingDispatchPort,
    founderQueue?: FounderQueuePort,
    execution?: StagingExecutionPort,
  ): DynamicModule {
    if (founderQueue && !dispatch)
      throw new Error("Founder queue requires isolated dispatch");
    if (execution && !dispatch)
      throw new Error("Execution requires isolated dispatch");
    return {
      module: StagingBookingModule,
      imports: [AuthModule.register(auth)],
      controllers: [
        StagingBookingController,
        ...(dispatch ? [StagingDispatchController] : []),
        ...(founderQueue ? [StagingFounderQueueController] : []),
        ...(execution ? [StagingExecutionController] : []),
      ],
      providers: [
        { provide: StagingBookingPort, useValue: booking },
        ...(dispatch
          ? [{ provide: StagingDispatchPort, useValue: dispatch }]
          : []),
        ...(founderQueue
          ? [{ provide: FounderQueuePort, useValue: founderQueue }]
          : []),
        ...(execution
          ? [{ provide: StagingExecutionPort, useValue: execution }]
          : []),
        { provide: APP_FILTER, useClass: StagingRequestFilter },
      ],
    };
  }
}
