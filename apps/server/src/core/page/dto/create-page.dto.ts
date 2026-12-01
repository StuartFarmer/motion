import {
  Allow,
  IsInt,
  IsObject,
  Min,
  ValidateNested,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  ValidateIf,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

export type ContentFormat = 'json' | 'markdown' | 'html';

export class InitialDatabaseCellDto {
  @IsUUID() id: string;
  @IsInt() @Min(1) revision: number;
  @Allow() value: unknown;
}

export class CreatePageDto {
  @IsOptional() @IsUUID() teamDatabaseId?: string;
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => InitialDatabaseCellDto)
  initialCell?: InitialDatabaseCellDto;

  @IsOptional()
  @IsString()
  title?: string;

  @ValidateIf((o) => o.recordStatus !== undefined)
  @IsIn(['todo', 'in-progress', 'done'])
  recordStatus?: 'todo' | 'in-progress' | 'done';

  @IsOptional()
  @IsString()
  icon?: string;

  @IsOptional()
  @IsString()
  parentPageId?: string;

  @IsUUID()
  spaceId: string;

  @IsOptional()
  content?: string | object;

  @ValidateIf((o) => o.content !== undefined)
  @Transform(({ value }) => value?.toLowerCase() ?? 'json')
  @IsIn(['json', 'markdown', 'html'])
  format?: ContentFormat = 'json';
}
