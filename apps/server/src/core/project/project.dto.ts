import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export class ProjectIdDto {
  @IsUUID()
  projectId: string;
}

export class ProjectSpaceDto {
  @IsUUID()
  spaceId: string;
}

export class CreateProjectDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 100)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  icon?: string;
}

export class ProjectMemberDto extends ProjectIdDto {
  @IsUUID()
  userId: string;

  @ValidateIf((_object, value) => value !== null)
  @IsIn(['reader', 'writer', 'admin'])
  role: 'reader' | 'writer' | 'admin' | null;
}

export class SpaceInheritanceDto extends ProjectSpaceDto {
  @IsBoolean()
  inheritProjectAccess: boolean;
}

export class SpaceOverrideDto extends ProjectSpaceDto {
  @IsUUID()
  userId: string;

  @ValidateIf((_object, value) => value !== null)
  @IsIn(['none', 'reader', 'writer'])
  role: 'none' | 'reader' | 'writer' | null;
}
