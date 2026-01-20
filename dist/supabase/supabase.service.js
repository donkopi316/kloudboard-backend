"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SupabaseService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const supabase_js_1 = require("@supabase/supabase-js");
const undici_1 = require("undici");
const supabaseAgent = new undici_1.Agent({
    connect: {
        timeout: 30000,
    },
    headersTimeout: 30000,
    bodyTimeout: 60000,
});
async function fetchWithTimeout(input, init) {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
        controller.abort();
    }, 60000);
    try {
        const existingSignal = init?.signal;
        let finalSignal = controller.signal;
        if (existingSignal) {
            const merged = new AbortController();
            existingSignal.addEventListener('abort', () => merged.abort());
            controller.signal.addEventListener('abort', () => merged.abort());
            finalSignal = merged.signal;
        }
        const fetchInit = {
            ...init,
            signal: finalSignal,
            dispatcher: supabaseAgent,
        };
        const response = await fetch(input, fetchInit);
        clearTimeout(timeout);
        return response;
    }
    catch (error) {
        clearTimeout(timeout);
        if (error.name === 'AbortError' || error.code === 'UND_ERR_CONNECT_TIMEOUT' || error.cause?.code === 'UND_ERR_CONNECT_TIMEOUT') {
            const timeoutError = new Error(`Request timeout after 60 seconds`);
            timeoutError.code = 'TIMEOUT';
            timeoutError.cause = error.cause || error;
            throw timeoutError;
        }
        if (error.cause?.code === 'EAI_AGAIN' || error.cause?.code === 'ENOTFOUND' || error.cause?.syscall === 'getaddrinfo') {
            error.cause = error.cause;
        }
        throw error;
    }
}
let SupabaseService = class SupabaseService {
    constructor(configService) {
        this.configService = configService;
        this.serviceClient = null;
        const supabaseUrl = this.configService.get('NEXT_PUBLIC_SUPABASE_URL');
        const supabaseKey = this.configService.get('NEXT_PUBLIC_SUPABASE_ANON_KEY');
        const serviceRoleKey = this.configService.get('SUPABASE_SERVICE_ROLE_KEY');
        if (!supabaseUrl || !supabaseKey) {
            throw new Error('Supabase URL and Key are required');
        }
        this.supabase = (0, supabase_js_1.createClient)(supabaseUrl, supabaseKey, {
            global: {
                fetch: fetchWithTimeout,
            },
            auth: {
                autoRefreshToken: true,
                persistSession: false,
                detectSessionInUrl: false,
            },
        });
        if (serviceRoleKey) {
            this.serviceClient = (0, supabase_js_1.createClient)(supabaseUrl, serviceRoleKey, {
                global: {
                    fetch: fetchWithTimeout,
                },
                auth: {
                    autoRefreshToken: false,
                    persistSession: false,
                },
            });
        }
    }
    getClient() {
        return this.supabase;
    }
    getServiceClient() {
        if (!this.serviceClient) {
            throw new Error('Service role client is not available. Check SUPABASE_SERVICE_ROLE_KEY configuration.');
        }
        return this.serviceClient;
    }
    getClientWithRLS(bypassRLS = false) {
        return bypassRLS ? this.getServiceClient() : this.getClient();
    }
    async getAuthenticatedClient(accessToken) {
        const supabaseUrl = this.configService.get('NEXT_PUBLIC_SUPABASE_URL');
        const supabaseKey = this.configService.get('NEXT_PUBLIC_SUPABASE_ANON_KEY');
        const client = (0, supabase_js_1.createClient)(supabaseUrl || '', supabaseKey || '', {
            global: {
                fetch: fetchWithTimeout,
                headers: { Authorization: `Bearer ${accessToken}` },
            },
            auth: {
                autoRefreshToken: false,
                persistSession: false,
                detectSessionInUrl: false,
            },
        });
        return client;
    }
};
exports.SupabaseService = SupabaseService;
exports.SupabaseService = SupabaseService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [config_1.ConfigService])
], SupabaseService);
//# sourceMappingURL=supabase.service.js.map