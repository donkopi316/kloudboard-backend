import { Type } from 'class-transformer';
import {
  IsArray,
  IsUUID,
  ValidateNested,
  IsInt,
  Min,
} from 'class-validator';

export class ChannelCategoryPositionItem {
  @IsUUID()
  id!: string;

  @IsInt()
  @Min(0)
  position!: number;
}

export class ReorderChannelCategoriesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ChannelCategoryPositionItem)
  items!: ChannelCategoryPositionItem[];
}
