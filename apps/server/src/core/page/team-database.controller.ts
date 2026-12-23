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
  ArrayUnique,
  IsArray,
  IsIn,
  IsBoolean,
  IsObject,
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
  acceptsDefinition,
  acceptsPropertyValue,
  changePropertyKind,
  isChoiceProperty,
  isLookupTarget,
  isModelProperty,
  newChoices,
  convertPropertyValue,
  pageTitleProperty,
  propertyKinds,
  rollupOperations,
  type RollupOperation,
  type PropertyDefinition,
  type PropertyKind,
  type PropertySettings,
  type RecordProperty,
  type PropertyValue,
} from '@docmost/editor-ext';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import {
  validateDatabaseValue,
  columnAcceptsValues,
  activeRelationIds,
  dependentsAcceptKind,
  lockModelSchema,
  modelDependents,
} from './services/database-value';
import {
  assertModelTable,
  searchModelRecords,
  visibleModelFields,
  visibleModelTables,
  visibleModelTargets,
} from './services/database-model';
import { resolveModelCells } from './services/database-model-cells';
import { PagePermissionRepo } from '@docmost/db/repos/page/page-permission.repo';
import {
  KyselyDB,
  type KyselyTransaction,
} from '@docmost/db/types/kysely.types';
import { User } from '@docmost/db/types/entity.types';
import { PageAccessService } from './page-access/page-access.service';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OAuthScope } from '../../common/decorators/oauth-scope.decorator';

class DatabaseDto {
  @IsUUID() pageId: string;
  @IsOptional() @IsUUID() blockId?: string;
}

class ModelTargetDto extends DatabaseDto {
  @IsUUID() targetPageId: string;
  @IsUUID() targetBlockId: string;
}

class ModelRecordSearchDto extends ModelTargetDto {
  @IsOptional() @IsString() @MaxLength(200) search?: string;
}

class InlineModelValueDto extends ModelTargetDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  ids: string[];
  @IsOptional() @IsIn(['lookup', 'rollup']) kind?: 'lookup' | 'rollup';
  @IsOptional() @IsUUID() targetPropertyId?: string;
  @IsOptional() @IsIn(rollupOperations) operation?: RollupOperation;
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
  @IsOptional() @IsObject() settings?: PropertySettings;
}

class CellDto extends PropertyDto {
  @IsUUID() recordId: string;
  @Allow() value: unknown;
  @Allow() previous: unknown;
  @IsOptional() @IsBoolean() addChoices?: boolean;
}

function cellScope(pageId: string, blockId: string, id: string) {
  return sql`database_id = ${pageId} AND block_id = ${blockId} AND property_id = ${id}`;
}

function isCellChange(current: unknown, requested: unknown, previous: unknown) {
  if (isDeepStrictEqual(current, requested)) return false;
  if (!isDeepStrictEqual(current, previous))
    throw new ConflictException(
      'This cell was edited. Cancel to see the latest value',
    );
  return true;
}

function columnValues(
  trx: KyselyTransaction,
  scope: ReturnType<typeof cellScope>,
) {
  return sql<{
    value: PropertyValue;
  }>`SELECT DISTINCT value FROM team_database_cells WHERE ${scope}`.execute(
    trx,
  );
}

async function storedProperty(
  trx: KyselyTransaction,
  pageId: string,
  blockId: string,
  id: string,
  revision: number | undefined,
  edit: boolean,
) {
  const {
    rows: [property],
  } =
    await sql<RecordProperty>`SELECT id, name, kind, options, settings, revision FROM team_database_properties
    WHERE database_id = ${pageId} AND block_id = ${blockId} AND id = ${id} ${edit ? sql`FOR UPDATE` : sql`FOR SHARE`}`.execute(
      trx,
    );
  if (!property || property.revision !== revision)
    throw new ConflictException('Column changed. Reopen its settings');
  return property;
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

  private async validateDefinition(
    trx: KyselyTransaction,
    user: User,
    pageId: string,
    blockId: string,
    id: string,
    definition: PropertyDefinition,
  ) {
    if (!acceptsDefinition(definition))
      throw new BadRequestException(
        'Invalid choices or settings for this property type',
      );
    const { kind, settings } = definition;
    if (!isModelProperty(kind)) return;
    const acl = this.permissions.canUserAccessPageExpression(user.id);
    await assertModelTable(trx, user, pageId, blockId, acl);
    if (kind === 'relation') {
      await assertModelTable(
        trx,
        user,
        settings.targetPageId,
        settings.targetBlockId,
        acl,
      );
      return;
    }
    const {
      rows: [relation],
    } = await sql<RecordProperty<'relation'>>`
      SELECT settings FROM team_database_properties WHERE database_id = ${pageId}
        AND block_id = ${blockId} AND id = ${settings.relationPropertyId} AND kind = 'relation'`.execute(
      trx,
    );
    if (!relation || settings.relationPropertyId === id)
      throw new BadRequestException('Choose a relation from this table');
    const { targetPageId, targetBlockId } = relation.settings;
    if (kind === 'rollup' && settings.operation === 'count') {
      await assertModelTable(trx, user, targetPageId, targetBlockId, acl);
      return;
    }
    const fields = await visibleModelFields(
      trx,
      user,
      targetPageId,
      targetBlockId,
      acl,
    );
    const field = fields.find(
      (field) => field.id === settings.targetPropertyId,
    );
    if (
      !field ||
      (pageId === targetPageId &&
        blockId === targetBlockId &&
        id === field.id) ||
      (kind === 'lookup'
        ? !isLookupTarget(field.kind)
        : field.kind !== 'number')
    )
      throw new BadRequestException(
        'Choose a compatible field from the related table',
      );
  }

  @Post('properties')
  @HttpCode(200)
  @OAuthScope('read')
  async read(@Body() dto: DatabaseDto, @AuthUser() user: User) {
    const parent = await this.authorize(dto.pageId, user, false);
    const blockId = dto.blockId?.toLowerCase() ?? parent.id;
    return this.db
      .transaction()
      .setIsolationLevel('repeatable read')
      .execute(async (trx) => {
        const { rows: properties } = await sql<RecordProperty>`
        SELECT id, name, kind, options, settings, revision FROM team_database_properties
        WHERE database_id = ${parent.id} AND block_id = ${blockId} ORDER BY created_at, id
      `.execute(trx);
        const titleProperty =
          properties.find((p) => p.id === blockId) ??
          pageTitleProperty(blockId);
        const columns = properties.filter((p) => p.id !== blockId);
        if (!columns.length)
          return {
            titleProperty,
            properties: columns,
            cells: [],
            linkedRecords: {},
          };
        const acl = this.permissions.canUserAccessPageExpression(user.id);
        const { rows } = await sql<{
          recordId: string;
          propertyId: string | null;
          value: PropertyValue;
        }>`
        SELECT pages.id AS record_id, c.property_id, c.value FROM pages
        LEFT JOIN team_database_cells c ON c.record_id = pages.id AND c.database_id = ${parent.id} AND c.block_id = ${blockId}
        WHERE pages.parent_page_id = ${parent.id} AND pages.space_id = ${parent.spaceId}
          AND pages.workspace_id = ${user.workspaceId}
          AND COALESCE(pages.team_database_id, pages.parent_page_id) = ${blockId}
          AND pages.deleted_at IS NULL AND ${acl}
      `.execute(trx);
        const {
          properties: resolved,
          cells,
          linkedRecords,
        } = await resolveModelCells(trx, user, acl, columns, rows);
        // Resolve only user IDs referenced by cells the viewer can read.
        const personColumns = new Set(
          columns.filter((p) => p.kind === 'person').map((p) => p.id),
        );
        const ids = [
          ...new Set(
            cells.flatMap((c) =>
              personColumns.has(c.propertyId) && Array.isArray(c.value)
                ? c.value
                : [],
            ),
          ),
        ];
        const people = ids.length
          ? (
              await sql<{ id: string; name: string }>`
        SELECT id, name FROM users WHERE workspace_id = ${parent.workspaceId}
        AND deleted_at IS NULL AND id = ANY(${ids}::uuid[])`.execute(trx)
            ).rows
          : [];
        return {
          titleProperty,
          properties: resolved,
          cells,
          linkedRecords,
          people: Object.fromEntries(people.map((p) => [p.id, p.name])),
        };
      });
  }

  @Post('model-tables')
  @HttpCode(200)
  @OAuthScope('read')
  async modelTables(@Body() dto: DatabaseDto, @AuthUser() user: User) {
    await this.authorize(dto.pageId, user, false);
    return {
      tables: await visibleModelTables(
        this.db,
        user,
        this.permissions.canUserAccessPageExpression(user.id),
      ),
    };
  }

  @Post('model-fields')
  @HttpCode(200)
  @OAuthScope('read')
  async modelFields(@Body() dto: ModelTargetDto, @AuthUser() user: User) {
    await this.authorize(dto.pageId, user, false);
    return {
      properties: await visibleModelFields(
        this.db,
        user,
        dto.targetPageId,
        dto.targetBlockId,
        this.permissions.canUserAccessPageExpression(user.id),
      ),
    };
  }

  @Post('model-records')
  @HttpCode(200)
  @OAuthScope('read')
  async modelRecords(
    @Body() dto: ModelRecordSearchDto,
    @AuthUser() user: User,
  ) {
    await this.authorize(dto.pageId, user, false);
    return {
      records: await searchModelRecords(
        this.db,
        user,
        dto.targetPageId,
        dto.targetBlockId,
        dto.search?.trim() ?? '',
        this.permissions.canUserAccessPageExpression(user.id),
      ),
    };
  }

  @Post('inline-model-value')
  @HttpCode(200)
  @OAuthScope('read')
  async inlineModelValue(
    @Body() dto: InlineModelValueDto,
    @AuthUser() user: User,
  ) {
    await this.authorize(dto.pageId, user, false);
    const relation: RecordProperty<'relation'> = {
      id: dto.targetBlockId,
      name: '',
      kind: 'relation',
      revision: 1,
      options: [],
      settings: {
        targetPageId: dto.targetPageId,
        targetBlockId: dto.targetBlockId,
      },
    };
    const columns: RecordProperty[] = [relation];
    if (dto.kind) {
      const field: RecordProperty<'lookup' | 'rollup'> = {
        id: 'result',
        name: '',
        kind: dto.kind,
        revision: 1,
        options: [],
        settings: {
          relationPropertyId: dto.targetBlockId,
          ...(dto.operation && { operation: dto.operation }),
          ...(dto.targetPropertyId && {
            targetPropertyId: dto.targetPropertyId,
          }),
        },
      };
      if (!acceptsDefinition(field))
        throw new BadRequestException('Invalid derived property');
      columns.push(field);
    }
    const { cells, linkedRecords } = await resolveModelCells(
      this.db,
      user,
      this.permissions.canUserAccessPageExpression(user.id),
      columns,
      [{ recordId: dto.pageId, propertyId: relation.id, value: dto.ids }],
    );
    return {
      linkedRecords,
      value:
        cells.find(
          (cell) => cell.propertyId === (dto.kind ? 'result' : relation.id),
        )?.value ?? null,
    };
  }

  @Post('type-options')
  @HttpCode(200)
  @OAuthScope('read')
  async typeOptions(@Body() dto: PropertyDto, @AuthUser() user: User) {
    const parent = await this.authorize(dto.pageId, user, true);
    const blockId = dto.blockId?.toLowerCase() ?? parent.id;
    if (dto.id.toLowerCase() === blockId) return { kinds: ['text'] };
    return this.db.transaction().execute(async (trx) => {
      const property = await storedProperty(
        trx,
        parent.id,
        blockId,
        dto.id,
        dto.revision,
        false,
      );
      const { rows } = await columnValues(
        trx,
        cellScope(parent.id, blockId, dto.id),
      );
      const kinds: PropertyKind[] = [];
      const dependents = await modelDependents(
        trx,
        parent.id,
        blockId,
        property.id,
      );
      for (const kind of propertyKinds) {
        if (
          kind === property.kind ||
          (dependentsAcceptKind(dependents, kind) &&
            (await columnAcceptsValues(
              trx,
              parent.workspaceId,
              property.kind,
              changePropertyKind(property, kind),
              rows,
            )))
        )
          kinds.push(kind);
      }
      return { kinds };
    });
  }

  @Post('save-property')
  @HttpCode(200)
  @OAuthScope('write')
  async save(@Body() dto: SavePropertyDto, @AuthUser() user: User) {
    const parent = await this.authorize(dto.pageId, user, true);
    const blockId = dto.blockId?.toLowerCase() ?? parent.id;
    const name = dto.name.trim();
    const options = dto.options.map((item) => item.trim());
    if (!name || name.includes('\0'))
      throw new BadRequestException('Choose a different column name');
    const id = dto.id?.toLowerCase() ?? randomUUID();
    await this.db.transaction().execute(async (trx) => {
      await lockModelSchema(trx, parent.workspaceId);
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
      const old = dto.id
        ? await storedProperty(trx, parent.id, blockId, id, dto.revision, true)
        : undefined;
      const settings: PropertySettings =
        dto.settings === undefined
          ? old?.kind === dto.kind
            ? old.settings
            : {}
          : dto.settings;
      const definition = { kind: dto.kind, options, settings };
      await this.validateDefinition(
        trx,
        user,
        parent.id,
        blockId,
        id,
        definition,
      );
      if (!old) {
        await sql`INSERT INTO team_database_properties (database_id, block_id, id, name, kind, options, settings)
          VALUES (${parent.id}, ${blockId}, ${id}, ${name}, ${dto.kind}, ${JSON.stringify(options)}::text::jsonb, ${JSON.stringify(settings)}::text::jsonb)`.execute(
          trx,
        );
        return;
      }
      const retarget =
        old.kind === 'relation' &&
        dto.kind === 'relation' &&
        (settings.targetPageId !== old.settings.targetPageId ||
          settings.targetBlockId !== old.settings.targetBlockId);
      if (retarget || old.kind !== dto.kind) {
        const dependents = await modelDependents(trx, parent.id, blockId, id);
        if (
          (retarget && dependents.length) ||
          !dependentsAcceptKind(dependents, dto.kind)
        )
          throw new ConflictException('Update the dependent columns first');
      }
      if (
        retarget ||
        old.kind !== dto.kind ||
        old.options.some((option) => !options.includes(option)) ||
        (dto.kind === 'relation' && settings.relationLimit === 1) ||
        (dto.kind === 'person' && settings?.personLimit === 1)
      ) {
        const scope = cellScope(parent.id, blockId, id);
        const { rows } = await columnValues(trx, scope);
        if (
          (retarget && rows.length) ||
          !(await columnAcceptsValues(
            trx,
            parent.workspaceId,
            old.kind,
            definition,
            rows,
          ))
        ) {
          throw new ConflictException(
            'Existing cells do not fit this definition. Clear or update those cells first',
          );
        }
        if (old.kind !== dto.kind) {
          const changes = rows.flatMap(({ value }) => {
            const replacement = convertPropertyValue(old.kind, dto.kind, value);
            return isDeepStrictEqual(value, replacement)
              ? []
              : [{ original: value, replacement }];
          });
          if (changes.length) {
            // Converted nulls represent empty cells, which have no stored row.
            await sql`WITH changes AS (
              SELECT * FROM jsonb_to_recordset(${JSON.stringify(changes)}::text::jsonb) AS x(original jsonb, replacement jsonb)
            ), cleared AS (
              DELETE FROM team_database_cells USING changes
              WHERE ${scope} AND value = original AND replacement IS NULL
            )
            UPDATE team_database_cells SET value = replacement FROM changes
            WHERE ${scope} AND value = original AND replacement IS NOT NULL`.execute(
              trx,
            );
          }
        }
      }
      await sql`UPDATE team_database_properties SET name = ${name}, kind = ${dto.kind},
        options = ${JSON.stringify(options)}::text::jsonb, settings = ${JSON.stringify(settings)}::text::jsonb, revision = revision + 1
        WHERE database_id = ${parent.id} AND block_id = ${blockId} AND id = ${id}`.execute(
        trx,
      );
    });
  }

  @Post('remove-property')
  @HttpCode(200)
  @OAuthScope('write')
  async remove(@Body() dto: PropertyDto, @AuthUser() user: User) {
    const parent = await this.authorize(dto.pageId, user, true);
    const blockId = dto.blockId?.toLowerCase() ?? parent.id;
    const id = dto.id.toLowerCase();
    if (id === blockId)
      throw new BadRequestException('The page title column is required');
    await this.db.transaction().execute(async (trx) => {
      await lockModelSchema(trx, parent.workspaceId);
      await storedProperty(trx, parent.id, blockId, id, dto.revision, true);
      if ((await modelDependents(trx, parent.id, blockId, id)).length)
        throw new ConflictException('Update the dependent columns first');
      await sql`DELETE FROM team_database_properties
        WHERE database_id = ${parent.id} AND block_id = ${blockId} AND id = ${id}`.execute(
        trx,
      );
    });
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
      } =
        await sql<RecordProperty>`SELECT id, name, kind, options, settings, revision
        FROM team_database_properties WHERE database_id = ${parent.id} AND block_id = ${blockId} AND id = ${dto.id}
        ${dto.addChoices ? sql`FOR UPDATE` : sql`FOR SHARE`}`.execute(trx);
      if (!property || property.revision !== dto.revision)
        throw new ConflictException('Column changed. Refresh the table');
      if (dto.addChoices && isChoiceProperty(property.kind)) {
        const extra = newChoices(property, dto.value);
        if (extra.length) {
          property.options = [...property.options, ...extra];
          if (!acceptsDefinition(property))
            throw new BadRequestException('Invalid new choices');
          await sql`UPDATE team_database_properties SET options = ${JSON.stringify(property.options)}::text::jsonb,
            revision = revision + 1 WHERE database_id = ${parent.id} AND block_id = ${blockId} AND id = ${dto.id}`.execute(
            trx,
          );
        }
      }
      await validateDatabaseValue(trx, parent.workspaceId, property, dto.value);
      const {
        rows: [cell],
      } = await sql<{
        value: PropertyValue;
      }>`SELECT value FROM team_database_cells
        WHERE database_id = ${parent.id} AND block_id = ${blockId} AND property_id = ${dto.id} AND record_id = ${record.id}`.execute(
        trx,
      );
      const stored = cell?.value ?? null;
      let value = dto.value;
      if (property.kind === 'relation') {
        const links = Array.isArray(dto.value) ? dto.value : [];
        const before = Array.isArray(stored) ? stored : [];
        const { targetPageId, targetBlockId } = property.settings;
        const records = await visibleModelTargets(
          trx,
          user,
          targetPageId,
          targetBlockId,
          [...new Set([...before, ...links])],
          this.permissions.canUserAccessPageExpression(user.id),
        );
        const visible = new Set(records.map(({ id }) => id));
        if (links.some((id) => !visible.has(id)))
          throw new BadRequestException(
            'Choose available records from the related table',
          );
        const currentLinks = before.filter((id) => visible.has(id));
        const change = isCellChange(
          currentLinks,
          links,
          dto.previous === null ? [] : dto.previous,
        );
        const hidden = await activeRelationIds(
          trx,
          user.workspaceId,
          property.settings,
          before.filter((id) => !visible.has(id)),
        );
        const merged = change
          ? [...links, ...before.filter((id) => hidden.has(id))]
          : before.filter((id) => visible.has(id) || hidden.has(id));
        if (!acceptsPropertyValue(property, merged))
          throw new BadRequestException(
            'The selection exceeds the relation limit',
          );
        value = merged.length ? merged : null;
        if (isDeepStrictEqual(stored, value)) return;
      } else if (!isCellChange(stored, value, dto.previous)) return;
      if (value === null) {
        await sql`DELETE FROM team_database_cells WHERE database_id = ${parent.id} AND block_id = ${blockId}
          AND property_id = ${dto.id} AND record_id = ${record.id}`.execute(
          trx,
        );
      } else {
        await sql`INSERT INTO team_database_cells (database_id, block_id, property_id, record_id, value)
          VALUES (${parent.id}, ${blockId}, ${dto.id}, ${record.id}, ${JSON.stringify(value)}::text::jsonb)
          ON CONFLICT (database_id, block_id, property_id, record_id) DO UPDATE SET value = excluded.value`.execute(
          trx,
        );
      }
      await trx
        .updateTable('pages')
        .set({ lastUpdatedById: user.id, updatedAt: new Date() })
        .where('id', '=', record.id)
        .execute();
    });
  }
}
