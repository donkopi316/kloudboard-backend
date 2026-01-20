"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.JwtExceptionFilter = void 0;
const common_1 = require("@nestjs/common");
let JwtExceptionFilter = class JwtExceptionFilter {
    catch(exception, host) {
        const ctx = host.switchToHttp();
        const response = ctx.getResponse();
        const request = ctx.getRequest();
        const isJwtError = exception?.name === 'JsonWebTokenError' ||
            exception?.name === 'TokenExpiredError' ||
            exception?.name === 'NotBeforeError' ||
            exception?.message?.includes('jwt') ||
            exception?.message?.includes('token') ||
            exception instanceof common_1.UnauthorizedException ||
            (exception instanceof common_1.HttpException && exception.getStatus() === common_1.HttpStatus.UNAUTHORIZED);
        if (!isJwtError && !(exception instanceof common_1.HttpException)) {
            throw exception;
        }
        const status = exception instanceof common_1.HttpException ? exception.getStatus() : common_1.HttpStatus.UNAUTHORIZED;
        const message = exception.message || exception.name || 'Unauthorized';
        const url = request.url || request.path || 'unknown';
        response.status(status).json({
            statusCode: status,
            message: message || 'Unauthorized',
            timestamp: new Date().toISOString(),
            path: url,
        });
    }
};
exports.JwtExceptionFilter = JwtExceptionFilter;
exports.JwtExceptionFilter = JwtExceptionFilter = __decorate([
    (0, common_1.Catch)()
], JwtExceptionFilter);
//# sourceMappingURL=jwt-exception.filter.js.map