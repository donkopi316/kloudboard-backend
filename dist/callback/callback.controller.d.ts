import { CallBackService } from './callback.service';
import { CallBackDto } from './dto/sign-in.dto';
export declare class CallBackController {
    private authService;
    constructor(authService: CallBackService);
    callback(callBack: CallBackDto): Promise<any>;
}
//# sourceMappingURL=callback.controller.d.ts.map