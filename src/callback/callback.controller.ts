import { Controller, Get, Query } from '@nestjs/common';
import { CallBackService } from './callback.service';
import { CallBackDto } from './dto/sign-in.dto';

@Controller('auth')
export class CallBackController {
  constructor(private authService: CallBackService) { }

  @Get('callback')
  async callback(@Query() callBack: CallBackDto): Promise<any> {
    return this.authService.callback(callBack.code);
  }
}
