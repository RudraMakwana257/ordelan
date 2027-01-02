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
  acceptOfferRequest,
  acceptedOfferResponse,
  createdOfferResponse,
  createOfferRequest,
  errorResponse,
  keyPattern,
  parseAcceptOffer,
  parseCreateOffer,
  partnerOffersResponse,
} from "./staging-booking.wire.js";
import {
  DispatchFailure,
  StagingDispatchPort,
  dispatchErrors,
} from "./staging-dispatch.port.js";

function dispatchRoute(role: ApplicationRole, ...statuses: number[]) {
  return applyDecorators(
    RequireApplicationRole(role),
    Header("Cache-Control", "no-store"),
    ApiBearerAuth(),
    ...[400, 401, 403, ...statuses, 503].map((status) =>
      ApiResponse({ status, schema: errorResponse(status, dispatchErrors) }),
    ),
  );
}
function mutation(id: "bookingId" | "offerId") {
  return applyDecorators(
    ApiParam({
      name: id,
      required: true,
      schema: { type: "string", format: "uuid" },
    }),
    ApiHeader({
      name: "Idempotency-Key",
      required: true,
      schema: { type: "string", pattern: keyPattern.source },
    }),
    ...[413, 415].map((status) =>
      ApiResponse({ status, schema: errorResponse(status) }),
    ),
  );
}

@Controller("v1")
export class StagingDispatchController {
  constructor(private readonly dispatch: StagingDispatchPort) {}

  @Post("admin/bookings/:bookingId/offers")
  @dispatchRoute("admin", 404, 409)
  @mutation("bookingId")
  @ApiBody({ required: true, schema: createOfferRequest })
  @ApiResponse({ status: 201, schema: createdOfferResponse })
  offer(
    @Req() req: AuthRequest,
    @Param("bookingId") bookingId: string,
    @Body() body: unknown,
  ) {
    return this.run(req, (id) =>
      this.dispatch.offer(
        id,
        parseCreateOffer(bookingId, body, req.headers["idempotency-key"]),
      ),
    );
  }

  @Get("partners/me/offers")
  @dispatchRoute("partner")
  @ApiResponse({ status: 200, schema: partnerOffersResponse })
  list(
    @Req() req: AuthRequest,
    @Query() query: Record<string, unknown>,
    @Body() body: unknown,
  ) {
    return this.run(req, (id) => {
      if (body !== undefined || Object.keys(query).length !== 0)
        throw new DispatchFailure("INVALID_REQUEST");
      return this.dispatch.list(id);
    });
  }

  @Post("offers/:offerId/accept")
  @HttpCode(200)
  @dispatchRoute("partner", 404, 409)
  @mutation("offerId")
  @ApiBody({ required: true, schema: acceptOfferRequest })
  @ApiResponse({ status: 200, schema: acceptedOfferResponse })
  accept(
    @Req() req: AuthRequest,
    @Param("offerId") offerId: string,
    @Body() body: unknown,
  ) {
    return this.run(req, (id) =>
      this.dispatch.accept(
        id,
        parseAcceptOffer(offerId, body, req.headers["idempotency-key"]),
      ),
    );
  }

  private async run<T>(
    req: AuthRequest,
    action: (actor: string) => Promise<T>,
  ) {
    try {
      if (!req.actor) throw new DispatchFailure("UNAUTHENTICATED");
      return await action(req.actor.userId);
    } catch (cause) {
      const known =
        cause instanceof BookingFailure || cause instanceof DispatchFailure;
      const code = known ? cause.code : "SERVICE_UNAVAILABLE";
      if (code === "SERVICE_UNAVAILABLE")
        console.error(
          JSON.stringify({
            event: "staging_dispatch_unavailable",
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
