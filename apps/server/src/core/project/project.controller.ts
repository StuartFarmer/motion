import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { User } from '@docmost/db/types/entity.types';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ProjectService } from './project.service';
import {
  CreateProjectDto,
  ProjectIdDto,
  ProjectMemberDto,
  ProjectSpaceDto,
  SpaceInheritanceDto,
  SpaceOverrideDto,
} from './project.dto';

@UseGuards(JwtAuthGuard)
@Controller('projects')
export class ProjectController {
  constructor(private readonly projects: ProjectService) {}

  @Post('list')
  @HttpCode(HttpStatus.OK)
  list(@AuthUser() user: User) {
    return this.projects.list(user);
  }

  @Post('create')
  @HttpCode(HttpStatus.OK)
  create(@Body() dto: CreateProjectDto, @AuthUser() user: User) {
    return this.projects.create(user, dto);
  }

  @Post('members')
  @HttpCode(HttpStatus.OK)
  members(@Body() dto: ProjectIdDto, @AuthUser() user: User) {
    return this.projects.members(user, dto.projectId);
  }

  @Post('set-member')
  @HttpCode(HttpStatus.OK)
  setMember(@Body() dto: ProjectMemberDto, @AuthUser() user: User) {
    return this.projects.setMember(user, dto);
  }

  @Post('space-access')
  @HttpCode(HttpStatus.OK)
  spaceAccess(@Body() dto: ProjectSpaceDto, @AuthUser() user: User) {
    return this.projects.spaceAccess(user, dto.spaceId);
  }

  @Post('set-space-access')
  @HttpCode(HttpStatus.OK)
  setSpaceAccess(@Body() dto: SpaceOverrideDto, @AuthUser() user: User) {
    return this.projects.setSpaceAccess(user, dto);
  }

  @Post('update-space')
  @HttpCode(HttpStatus.OK)
  updateSpace(@Body() dto: SpaceInheritanceDto, @AuthUser() user: User) {
    return this.projects.updateSpace(user, dto);
  }
}
