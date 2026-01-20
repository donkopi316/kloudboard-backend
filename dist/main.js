"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const core_1 = require("@nestjs/core");
const common_1 = require("@nestjs/common");
const app_module_1 = require("./app.module");
const supabase_service_1 = require("./supabase/supabase.service");
const jwt_exception_filter_1 = require("./common/filters/jwt-exception.filter");
async function bootstrap() {
    const app = await core_1.NestFactory.create(app_module_1.AppModule);
    const supabaseService = app.get(supabase_service_1.SupabaseService);
    app.enableCors({
        origin: process.env.FRONTEND_URL || 'http://localhost:3000',
        credentials: true,
        allowedHeaders: ['Content-Type', 'Authorization'],
        exposedHeaders: ['Authorization'],
    });
    app.use(async (req, res, next) => {
        try {
            const auth = req?.headers?.authorization;
            if (auth) {
                const token = auth.replace('Bearer ', '').trim();
                try {
                    const supabase = await supabaseService.getAuthenticatedClient(token);
                    try {
                        const getUserPromise = supabase.auth.getUser(token);
                        const wrapperTimeout = new Promise((_, reject) => {
                            setTimeout(() => reject(new Error('getUser timeout after 45 seconds')), 45000);
                        });
                        const result = await Promise.race([
                            getUserPromise,
                            wrapperTimeout,
                        ]);
                        const { data: { user }, error } = result;
                        if (user && !error) {
                            req.user = {
                                ...user,
                                userId: user.id,
                            };
                            try {
                                const { data: betaData } = await supabase
                                    .from('beta_signups')
                                    .select('*')
                                    .eq('email', user?.email)
                                    .maybeSingle();
                                req.betaData = betaData;
                            }
                            catch (betaError) {
                                req.betaData = null;
                            }
                            req.supabase = supabase;
                        }
                        else if (error) {
                            const isNetworkError = error?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                                error?.message?.includes('timeout') ||
                                error?.message?.includes('fetch failed');
                            if (!isNetworkError) {
                                console.error('[Auth Middleware] getUser error:', error.message);
                            }
                        }
                    }
                    catch (getUserError) {
                        const isNetworkError = getUserError?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                            getUserError?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                            getUserError?.cause?.code === 'EAI_AGAIN' ||
                            getUserError?.cause?.code === 'ENOTFOUND' ||
                            getUserError?.message?.includes('timeout') ||
                            getUserError?.message?.includes('fetch failed') ||
                            getUserError?.message?.includes('getaddrinfo') ||
                            getUserError?.name === 'AbortError' ||
                            getUserError?.cause?.syscall === 'getaddrinfo';
                        if (isNetworkError) {
                            return;
                        }
                        console.error('[Auth Middleware] Non-network error:', getUserError?.message);
                    }
                }
                catch (authError) {
                    const isNetworkError = authError?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                        authError?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                        authError?.cause?.code === 'EAI_AGAIN' ||
                        authError?.cause?.code === 'ENOTFOUND' ||
                        authError?.message?.includes('timeout') ||
                        authError?.message?.includes('fetch failed') ||
                        authError?.message?.includes('getaddrinfo') ||
                        authError?.cause?.syscall === 'getaddrinfo';
                    if (!isNetworkError) {
                        console.error('[Auth Middleware] Auth error:', authError?.message);
                    }
                }
            }
        }
        catch (e) {
            console.error('[Auth Middleware] Unexpected error:', e?.message);
        }
        finally {
            next();
        }
    });
    app.useGlobalFilters(new jwt_exception_filter_1.JwtExceptionFilter());
    app.useGlobalPipes(new common_1.ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
    }));
    const port = process.env.PORT || 5000;
    await app.listen(port);
    console.log(`Application is running on: http://localhost:${port}`);
}
bootstrap();
//# sourceMappingURL=main.js.map