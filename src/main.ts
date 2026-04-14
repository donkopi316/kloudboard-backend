import { NestFactory } from "@nestjs/core";
import { ValidationPipe } from "@nestjs/common";
import morgan from "morgan";
import { config } from "dotenv";
import { resolve } from "path";
import { existsSync } from "fs";
import { AppModule } from "./app.module";
import { SupabaseService } from "./supabase/supabase.service";
import { JwtExceptionFilter } from "./common/filters/jwt-exception.filter";
import * as dns from "node:dns";

async function bootstrap() {
  // Prefer IPv4 first — avoids long connect timeouts when IPv6 is broken but IPv4 works (common on some networks).
  dns.setDefaultResultOrder("ipv4first");
  const cwd = process.cwd();
  const frontendEnvPaths = [
    resolve(cwd, "..", "kloudboard-frontend", ".env.local"),
    resolve(cwd, "kloudboard-frontend", ".env.local"),
  ];
  for (const p of frontendEnvPaths) {
    if (existsSync(p)) {
      config({ path: p, override: true });
      break;
    }
  }

  const app = await NestFactory.create(AppModule, {
    rawBody: true, // required for webhook signature verification (e.g. Dots/Svix)
  });

  const supabaseService = app.get(SupabaseService);

  const defaultOrigins = ["https://app.kloudboard.com", "https://staging.d2cepym8dp8rmt.amplifyapp.com", "http://localhost:3000", "http://app.localhost:3000"];
  const envOrigins = [
    process.env.FRONTEND_URL,
    process.env.FRONTEND_URLS,
  ]
    .filter(Boolean)
    .flatMap((value) =>
      String(value)
        .split(",")
        .map((origin) => origin.trim().replace(/\/$/, ""))
        .filter(Boolean),
    );
  const allowedOriginsSet = new Set([
    ...defaultOrigins.map((o) => o.replace(/\/$/, "")),
    ...envOrigins,
  ]);

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin) {
        return callback(null, true);
      }
      const normalized = origin.trim().replace(/\/$/, "");
      if (allowedOriginsSet.has(normalized)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Accept",
      "Accept-Language",
      "Origin",
      "X-Requested-With",
      "X-Frontend-Origin",
      "X-Callback-Base",
      "Content-Length",
      "X-Review-Share-Token",
    ],
    exposedHeaders: ["Authorization"],
    optionsSuccessStatus: 204,
    preflightContinue: false,
  });

  app.use(morgan("dev"));

  app.use(async (req: any, res: any, next: any) => {
    try {
      const auth = req?.headers?.authorization;

      if (auth) {
        const token = auth.replace("Bearer ", "").trim();

        try {
          const supabase = await supabaseService.getAuthenticatedClient(token);
          try {
            const GET_USER_TIMEOUT_MS = 75000;
            const runGetUser = () => {
              const getUserPromise = supabase.auth.getUser(token);
              const wrapperTimeout = new Promise<never>((_, reject) => {
                setTimeout(
                  () => reject(new Error("getUser timeout")),
                  GET_USER_TIMEOUT_MS,
                );
              });
              return Promise.race([getUserPromise, wrapperTimeout]) as Promise<
                Awaited<ReturnType<typeof supabase.auth.getUser>>
              >;
            };

            let result: Awaited<ReturnType<typeof supabase.auth.getUser>>;
            try {
              result = await runGetUser();
            } catch (firstError: any) {
              const isRetryable =
                firstError?.code === "TIMEOUT" ||
                firstError?.cause?.code === "UND_ERR_CONNECT_TIMEOUT" ||
                firstError?.message?.includes("timeout") ||
                firstError?.message?.includes("fetch failed");
              if (isRetryable) {
                await new Promise((r) => setTimeout(r, 2000));
                result = await runGetUser();
              } else {
                throw firstError;
              }
            }

            const {
              data: { user },
              error,
            } = result;

            if (user && !error) {
              req.user = {
                ...user,
                userId: user.id,
              };

              try {
                const { data: betaData } = await supabase
                  .from("beta_signups")
                  .select("*")
                  .eq("email", user?.email)
                  .maybeSingle();
                req.betaData = betaData;
              } catch (betaError) {
                req.betaData = null;
              }

              req.supabase = supabase;
            } else if (error) {
              const isNetworkError =
                error?.code === "UND_ERR_CONNECT_TIMEOUT" ||
                error?.message?.includes("timeout") ||
                error?.message?.includes("fetch failed");
              const isExpiredToken =
                error?.message?.includes("token is expired") ||
                error?.message?.includes("invalid claims") ||
                error?.message?.includes("invalid JWT");
              if (!isNetworkError && !isExpiredToken) {
                console.error(
                  "[Auth Middleware] getUser error:",
                  error.message,
                );
              }
            }
          } catch (getUserError: any) {
            const isNetworkError =
              getUserError?.code === "TIMEOUT" ||
              getUserError?.code === "UND_ERR_CONNECT_TIMEOUT" ||
              getUserError?.cause?.code === "UND_ERR_CONNECT_TIMEOUT" ||
              getUserError?.cause?.code === "EAI_AGAIN" ||
              getUserError?.cause?.code === "ENOTFOUND" ||
              getUserError?.message?.includes("timeout") ||
              getUserError?.message?.includes("fetch failed") ||
              getUserError?.message?.includes("getaddrinfo") ||
              getUserError?.name === "AbortError" ||
              getUserError?.cause?.syscall === "getaddrinfo";
            const isExpiredToken =
              getUserError?.message?.includes("token is expired") ||
              getUserError?.message?.includes("invalid claims") ||
              getUserError?.message?.includes("invalid JWT");

            if (isNetworkError) {
              if (!res.headersSent) {
                res.status(503).json({
                  error: "Authentication service unavailable",
                  code: "AUTH_SERVICE_UNAVAILABLE",
                });
              }
              return;
            }
            if (!isExpiredToken) {
              console.error(
                "[Auth Middleware] Non-network error:",
                getUserError?.message,
              );
            }
          }
        } catch (authError: any) {
          const isNetworkError =
            authError?.code === "UND_ERR_CONNECT_TIMEOUT" ||
            authError?.cause?.code === "UND_ERR_CONNECT_TIMEOUT" ||
            authError?.cause?.code === "EAI_AGAIN" ||
            authError?.cause?.code === "ENOTFOUND" ||
            authError?.message?.includes("timeout") ||
            authError?.message?.includes("fetch failed") ||
            authError?.message?.includes("getaddrinfo") ||
            authError?.cause?.syscall === "getaddrinfo";
          const isExpiredToken =
            authError?.message?.includes("token is expired") ||
            authError?.message?.includes("invalid claims") ||
            authError?.message?.includes("invalid JWT");

          if (!isNetworkError && !isExpiredToken) {
            console.error("[Auth Middleware] Auth error:", authError?.message);
          }
        }
      }
    } catch (e: any) {
      console.error("[Auth Middleware] Unexpected error:", e?.message);
    } finally {
      next();
    }
  });

  app.useGlobalFilters(new JwtExceptionFilter());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const port = process.env.PORT || 5000;
  await app.listen(port);
  console.log(`Application is running on: http://localhost:${port}`);
}
bootstrap();
