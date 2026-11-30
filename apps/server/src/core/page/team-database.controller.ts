import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  HttpCode,
  NotFoundException,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  Allow,
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { InjectKysely } from 'nestjs-kysely';
import { sql } from 'kysely';
import {
  acceptsPropertyValue,
  isChoiceProperty,
  pageTitleProperty,
  propertyKinds,
  type PropertyKind,
  type RecordProperty,
  type PropertyValue,
} from '@docmost/editor-ext';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import { PagePermissionRepo } from '@docmost/db/repos/page/page-permission.repo';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { User } from '@docmost/db/types/entity.types';
import { PageAccessService } from './page-access/page-access.service';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OAuthScope } from '../../common/decorators/oauth-scope.decorator';

class DatabaseDto {
  @IsUUID() pageId: string;
  @IsOptional() @IsUUID() blockId?: string;
}

class PropertyDto extends DatabaseDto {
  @IsUUID() id: string;
  @IsInt() @Min(1) revision: number;
}

class SavePropertyDto extends DatabaseDto {
  @IsOptional() @IsUUID() id?: string;
  @IsOptional() @IsInt() @Min(1) revision?: number;
  @IsString() @MaxLength(80) name: string;
  @IsIn([...propertyKinds]) kind: PropertyKind;
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(80, { each: true })
  options: string[];
}

class CellDto extends PropertyDto {
  @IsUUID() recordId: string;
  @Allow() value: unknown;
  @Allow() previous: unknown;
}

@UseGuards(JwtAuthGuard)
@Controller('team-databases')
export class TeamDatabaseController {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly pages: PageRepo,
    private readonly permissions: PagePermissionRepo,
    private readonly access: PageAccessService,
  ) {}

  private async authorize(id: string, user: User, edit: boolean) {
    const page = await this.pages.findById(id);
    if (!page || page.deletedAt || page.workspaceId !== user.workspaceId)
      throw new NotFoundException();
    if (edit) await this.access.validateCanEdit(page, user);
    else await this.access.validateCanView(page, user);
    return page;
  }

  @Post('properties')
  @HttpCode(200)
  @OAuthScope('read')
  async read(@Body() dto: DatabaseDto, @AuthUser() user: User) {
    const parent = await this.authorize(dto.pageId, user, false);
    const blockId = dto.blockId?.toLowerCase() ?? parent.id;
    const { rows: properties } = await sql<RecordProperty>`
      SELECT id, name, kind, options, revision FROM team_database_properties
      WHERE database_id = ${parent.id} AND block_id = ${blockId} ORDER BY created_at, id
    `.execute(this.db);
    const titleProperty =
      properties.find((p) => p.id === blockId) ?? pageTitleProperty(blockId);
    const columns = properties.filter((p) => p.id !== blockId);
    if (!columns.length)
      return { titleProperty, properties: columns, cells: [] };
    const { rows: cells } = await sql<{
      recordId: string;
      propertyId: string;
      value: PropertyValue;
    }>`
      SELECT c.record_id, c.property_id, c.value FROM team_database_cells c
      JOIN pages ON pages.id = c.record_id AND pages.parent_page_id = c.database_id
      WHERE c.database_id = ${parent.id} AND c.block_id = ${blockId}
        AND COALESCE(pages.team_database_id, pages.parent_page_id) = c.block_id AND pages.space_id = ${parent.spaceId}
        AND pages.deleted_at IS NULL AND ${this.permissions.canUserAccessPageExpression(user.id)}
    `.execute(this.db);
    return { titleProperty, properties: columns, cells };
  }

  @Post('save-property')
  @HttpCode(200)
  @OAuthScope('write')
  async save(@Body() dto: SavePropertyDto, @AuthUser() user: User) {
    const parent = await this.authorize(dto.pageId, user, true);
    const blockId = dto.blockId?.toLowerCase() ?? parent.id;
    const name = dto.name.trim();
    const options = dto.options.map((item) => item.trim());
    if (!name) throw new BadRequestException('Choose a different column name');
    const hasOptions = options.length > 0;
    if (
      isChoiceProperty(dto.kind) !== hasOptions ||
      options.some((item) => !item) ||
      new Set(options).size !== options.length
    ) {
      throw new BadRequestException(
        'Enter unique, nonempty choices for select columns',
      );
    }
    const id = dto.id?.toLowerCase() ?? randomUUID();
    await this.db.transaction().execute(async (trx) => {
      const current = await this.pages.findById(parent.id, {
        trx,
        withLock: true,
      });
      if (!current || current.deletedAt || current.spaceId !== parent.spaceId)
        throw new NotFoundException();
      if (id === blockId && dto.kind !== 'text')
        throw new BadRequestException('The page title is a text column');
      // Materialize the default name under the parent lock so concurrent renames and inserts share the unique index.
      await sql`INSERT INTO team_database_properties (database_id, block_id, id, name, kind)
        VALUES (${parent.id}, ${blockId}, ${blockId}, 'Name', 'text') ON CONFLICT (database_id, block_id, id) DO NOTHING`.execute(
        trx,
      );
      const duplicate = await sql`SELECT 1 FROM team_database_properties
        WHERE database_id = ${parent.id} AND block_id = ${blockId} AND lower(name) = lower(${name}) AND id <> ${id}`.execute(
        trx,
      );
      if (duplicate.rows.length)
        throw new ConflictException('A column already has this name');
      if (!dto.id) {
        await sql`INSERT INTO team_database_properties (database_id, block_id, id, name, kind, options)
          VALUES (${parent.id}, ${blockId}, ${id}, ${name}, ${dto.kind}, ${JSON.stringify(options)}::text::jsonb)`.execute(
          trx,
        );
        return;
      }
      const {
        rows: [old],
      } =
        await sql<RecordProperty>`SELECT kind, options, revision FROM team_database_properties
        WHERE database_id = ${parent.id} AND block_id = ${blockId} AND id = ${id} FOR UPDATE`.execute(
          trx,
        );
      if (!old || old.revision !== dto.revision)
        throw new ConflictException('Column changed. Reopen its settings');
      if (
        old.kind !== dto.kind ||
        old.options.some((option) => !options.includes(option))
      ) {
        const { rows } = await sql<{
          value: PropertyValue;
        }>`SELECT DISTINCT value FROM team_database_cells
          WHERE database_id = ${parent.id} AND block_id = ${blockId} AND property_id = ${id}`.execute(
          trx,
        );
        if (
          rows.some(
            ({ value }) =>
              !acceptsPropertyValue({ kind: dto.kind, options }, value),
          )
        ) {
          throw new ConflictException(
            'Existing cells do not fit this definition. Clear or update those cells first',
          );
        }
      }
      await sql`UPDATE team_database_properties SET name = ${name}, kind = ${dto.kind},
        options = ${JSON.stringify(options)}::text::jsonb, revision = revision + 1
        WHERE database_id = ${parent.id} AND block_id = ${blockId} AND id = ${id}`.execute(
        trx,
      );
    });
  }

  @Post('remove-property')
  @HttpCode(200)
  @OAuthScope('write')
  async remove(@Body() dto: PropertyDto, @AuthUser() user: User) {
    await this.authorize(dto.pageId, user, true);
    const blockId = (dto.blockId ?? dto.pageId).toLowerCase();
    if (dto.id.toLowerCase() === blockId)
      throw new BadRequestException('The page title column is required');
    const { rows } = await sql`DELETE FROM team_database_properties
      WHERE database_id = ${dto.pageId} AND block_id = ${blockId} AND id = ${dto.id} AND revision = ${dto.revision} RETURNING id`.execute(
      this.db,
    );
    if (!rows.length)
      throw new ConflictException('Column changed. Reopen its settings');
  }

  @Post('set-cell')
  @HttpCode(200)
  @OAuthScope('write')
  async setCell(@Body() dto: CellDto, @AuthUser() user: User) {
    const parent = await this.authorize(dto.pageId, user, true);
    const blockId = dto.blockId?.toLowerCase() ?? parent.id;
    if (dto.id.toLowerCase() === blockId)
      throw new BadRequestException('Edit the record page title instead');
    const record = await this.authorize(dto.recordId, user, true);
    if (record.parentPageId !== parent.id || record.spaceId !== parent.spaceId)
      throw new NotFoundException();
    await this.db.transaction().execute(async (trx) => {
      const current = await this.pages.findById(record.id, {
        trx,
        withLock: true,
      });
      if (
        !current ||
        current.deletedAt ||
        current.parentPageId !== parent.id ||
        (current.teamDatabaseId ?? parent.id) !== blockId ||
        current.spaceId !== parent.spaceId
      ) {
        throw new NotFoundException();
      }
      const {
        rows: [property],
      } = await sql<RecordProperty>`SELECT kind, options, revision
        FROM team_database_properties WHERE database_id = ${parent.id} AND block_id = ${blockId} AND id = ${dto.id} FOR SHARE`.execute(
        trx,
      );
      if (!property || property.revision !== dto.revision)
        throw new ConflictException('Column changed. Refresh the table');
      if (!acceptsPropertyValue(property, dto.value))
        throw new BadRequestException('Invalid value for this column');
      const {
        rows: [cell],
      } = await sql<{
        value: PropertyValue;
      }>`SELECT value FROM team_database_cells
        WHERE database_id = ${parent.id} AND block_id = ${blockId} AND property_id = ${dto.id} AND record_id = ${record.id}`.execute(
        trx,
      );
      const stored = cell?.value ?? null;
      if (isDeepStrictEqual(stored, dto.value)) return;
      if (!isDeepStrictEqual(stored, dto.previous))
        throw new ConflictException(
          'This cell was edited. Cancel to see the latest value',
        );
      if (dto.value === null) {
        await sql`DELETE FROM team_database_cells WHERE database_id = ${parent.id} AND block_id = ${blockId}
          AND property_id = ${dto.id} AND record_id = ${record.id}`.execute(
          trx,
        );
      } else {
        await sql`INSERT INTO team_database_cells (database_id, block_id, property_id, record_id, value)
          VALUES (${parent.id}, ${blockId}, ${dto.id}, ${record.id}, ${JSON.stringify(dto.value)}::text::jsonb)
          ON CONFLICT (database_id, block_id, property_id, record_id) DO UPDATE SET value = excluded.value`.execute(
          trx,
        );
      }
    });
  }
}
