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
  errorResponse,
  keyPattern,
  parseBooking,
  parseId,
  parseQuote,
  quoteRequest,
  quoteResponse,
} from "./staging-booking.wire.js";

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

// Fastify can reject malformed JSON before a route handler runs.
@Catch()
class StagingBadRequestFilter extends BaseExceptionFilter {
  constructor(private readonly adapter: HttpAdapterHost) {
    super(adapter.httpAdapter);
  }

  override catch(exception: unknown, host: ArgumentsHost) {
    const isParserBadRequest =
      (exception instanceof HttpException &&
        exception.getStatus() === 400 &&
        typeof exception.getResponse() === "string") ||
      (exception instanceof Error &&
        "statusCode" in exception &&
        exception.statusCode === 400);
    if (!isParserBadRequest) {
      super.catch(exception, host);
      return;
    }
    const context = host.switchToHttp();
    const { id } = context.getRequest<AuthRequest>();
    const [status, message] = bookingErrors.INVALID_REQUEST;
    this.adapter.httpAdapter.reply(
      context.getResponse(),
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
  @ApiBody({ required: true, schema: quoteRequest })
  @ApiResponse({ status: 201, schema: quoteResponse })
  createStagingQuote(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.run(req, (id) => this.booking.quote(id, parseQuote(body)));
  }

  @Post("bookings")
  @stagingCustomer()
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
  @ApiResponse({ status: 200, schema: bookingResponse })
  readStagingBooking(
    @Req() req: AuthRequest,
    @Param("id") rawId: string,
    @Body() body: unknown,
  ) {
    return this.run(req, (id) => {
      if (body !== undefined) throw new BookingFailure("INVALID_REQUEST");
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
  ): DynamicModule {
    return {
      module: StagingBookingModule,
      imports: [AuthModule.register(auth)],
      controllers: [StagingBookingController],
      providers: [
        { provide: StagingBookingPort, useValue: booking },
        { provide: APP_FILTER, useClass: StagingBadRequestFilter },
      ],
    };
  }
}
