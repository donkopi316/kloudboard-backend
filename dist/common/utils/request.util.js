"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.extractAccessToken = extractAccessToken;
function extractAccessToken(req) {
    const authHeader = req.headers?.authorization;
    return authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7)
        : undefined;
}
//# sourceMappingURL=request.util.js.map