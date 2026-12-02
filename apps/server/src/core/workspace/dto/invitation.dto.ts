import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { InviteUserRole } from '../../../common/helpers/types/permission';
import { NoUrls } from '../../../common/validators/no-urls.validator';

export class InviteUserDto {
  @IsArray()
  @ArrayMaxSize(50, {
    message: 'you cannot invite more than 50 users at a time',
  })
  @ArrayMinSize(1)
  @IsEmail({}, { each: true })
  emails: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(25, {
    message: 'you cannot add invited users to more than 25 groups at a time',
  })
  @ArrayMinSize(0)
  @IsUUID('all', { each: true })
  groupIds: string[];

  @IsEnum(InviteUserRole)
  role: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  message?: string;
}

export class ScopedInviteDto {
  @IsEmail()
  email: string;

  @IsOptional()
  @IsUUID()
  projectId?: string;

  @IsOptional()
  @IsUUID()
  spaceId?: string;

  @IsOptional()
  @IsIn(['reader', 'writer'])
  accessRole?: 'reader' | 'writer';
}

export class InvitationIdDto {
  @IsUUID()
  invitationId: string;
}

export class InvitationTokenDto extends InvitationIdDto {
  @IsNotEmpty()
  @IsString()
  token: string;
}

export class AcceptInviteDto extends InvitationTokenDto {
  @MinLength(2)
  @MaxLength(60)
  @IsString()
  @NoUrls()
  name: string;

  @IsOptional()
  @MinLength(8)
  @IsString()
  password?: string;
}

export class RevokeInviteDto extends InvitationIdDto {}
