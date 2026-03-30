import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsOptional,
  IsUUID,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export class ChannelSidebarPositionItem {
  @IsUUID()
  channel_id!: string;

  /** null = uncategorized */
  @IsOptional()
  @ValidateIf((_o, v) => v !== null && v !== undefined)
  @IsUUID()
  category_id?: string | null;

  @IsInt()
  @Min(0)
  sidebar_position!: number;
}

export class ReorderChannelsSidebarDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ChannelSidebarPositionItem)
  items!: ChannelSidebarPositionItem[];
}
