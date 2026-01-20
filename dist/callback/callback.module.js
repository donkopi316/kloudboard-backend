"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CallBackModule = void 0;
const common_1 = require("@nestjs/common");
const callback_service_1 = require("./callback.service");
const callback_controller_1 = require("./callback.controller");
const supabase_service_1 = require("../supabase/supabase.service");
let CallBackModule = class CallBackModule {
};
exports.CallBackModule = CallBackModule;
exports.CallBackModule = CallBackModule = __decorate([
    (0, common_1.Module)({
        controllers: [callback_controller_1.CallBackController],
        providers: [callback_service_1.CallBackService, supabase_service_1.SupabaseService],
        exports: [callback_service_1.CallBackService],
    })
], CallBackModule);
//# sourceMappingURL=callback.module.js.map