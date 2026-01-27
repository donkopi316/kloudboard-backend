import { IsArray, IsString } from 'class-validator';

export class MarkInboxReadBulkDto {
  @IsArray()
  @IsString({ each: true })
  item_ids!: string[];
}
