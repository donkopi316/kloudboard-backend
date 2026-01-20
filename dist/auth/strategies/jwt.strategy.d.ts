import { Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
declare const JwtStrategy_base: new (...args: any[]) => Strategy;
export declare class JwtStrategy extends JwtStrategy_base {
    constructor(configService: ConfigService);
    validate(req: Request, payload: any): Promise<{
        userId: any;
        email: any;
        role: any;
    }>;
}
export {};
//# sourceMappingURL=jwt.strategy.d.ts.map