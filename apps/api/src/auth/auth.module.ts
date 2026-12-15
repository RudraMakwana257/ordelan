import {
  HttpException,
  Injectable,
  Module,
  SetMetadata,
  UseGuards,
  applyDecorators,
} from "@nestjs/common";
import type {
  CanActivate,
  DynamicModule,
  ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import {
  AccessTokenVerifier,
  KeySourceUnavailable,
} from "./access-token-verifier.js";
import type { VerifiedAccessToken } from "./access-token-verifier.js";
import type {
  ApplicationRole,
  CurrentApplicationSession,
  TrustedAuthState,
} from "./trusted-auth-state.js";

const requiredRole = Symbol("required application role");

interface AuthRequest {
  readonly id: string;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  actor?: { readonly userId: string };
}

const errors = {
  401: { code: "UNAUTHENTICATED", message: "Authentication required" },
  403: { code: "FORBIDDEN", message: "Access denied" },
  503: { code: "SERVICE_UNAVAILABLE", message: "Service is unavailable" },
};

function authError(status: keyof typeof errors, requestId: string) {
  return new HttpException({ error: { ...errors[status], requestId } }, status);
}

class RequestAuthenticator {
  constructor(
    private readonly verifier: AccessTokenVerifier,
    private readonly state: TrustedAuthState,
  ) {}

  async authenticate(request: AuthRequest) {
    const authorization = request.headers.authorization;
    const token =
      typeof authorization === "string"
        ? /^Bearer +([\w-]+\.[\w-]+\.[\w-]*)$/i.exec(authorization)?.[1]
        : undefined;
    if (!token) throw authError(401, request.id);

    let verified: VerifiedAccessToken;
    try {
      verified = await this.verifier.verify(token);
    } catch (error) {
      throw authError(
        error instanceof KeySourceUnavailable ? 503 : 401,
        request.id,
      );
    }

    let current: CurrentApplicationSession | null;
    try {
      current = await this.state.lookup(verified.session);
    } catch {
      throw authError(503, request.id);
    }
    if (!current) throw authError(401, request.id);

    return { current, hasAal2: verified.hasAal2 };
  }
}

@Injectable()
class ApplicationRoleGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authenticator: RequestAuthenticator,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const { current, hasAal2 } = await this.authenticator.authenticate(request);
    const role = this.reflector.get<ApplicationRole | undefined>(
      requiredRole,
      context.getHandler(),
    );
    if (
      !role ||
      !current.roles.includes(role) ||
      (role === "admin" && !hasAal2)
    ) {
      throw authError(403, request.id);
    }

    request.actor = { userId: current.userId };
    return true;
  }
}

export function RequireApplicationRole(role: ApplicationRole): MethodDecorator {
  return applyDecorators(
    SetMetadata(requiredRole, role),
    UseGuards(ApplicationRoleGuard),
  );
}

@Module({})
export class AuthModule {
  static register(options: {
    readonly supabaseUrl: string | undefined;
    readonly trustedState: TrustedAuthState;
    readonly fetchJwks?: typeof fetch;
  }): DynamicModule {
    return {
      module: AuthModule,
      providers: [
        {
          provide: RequestAuthenticator,
          useFactory: () =>
            new RequestAuthenticator(
              new AccessTokenVerifier(options.supabaseUrl, options.fetchJwks),
              options.trustedState,
            ),
        },
      ],
      exports: [RequestAuthenticator],
    };
  }
}

export type { AuthRequest };
export type {
  ApplicationRole,
  TrustedAuthState,
} from "./trusted-auth-state.js";
