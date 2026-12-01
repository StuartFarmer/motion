import { Injectable } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB, KyselyTransaction } from '@docmost/db/types/kysely.types';
import { dbOrTx } from '@docmost/db/utils';
import {
  InsertablePageAccess,
  InsertablePagePermission,
  PageAccess,
  PagePermission,
} from '@docmost/db/types/entity.types';
import { PaginationOptions } from '@docmost/db/pagination/pagination-options';
import { ExpressionBuilder, RawBuilder, sql, SqlBool } from 'kysely';
import { GroupRepo } from '@docmost/db/repos/group/group.repo';
import { DB } from '@docmost/db/types/db';
import {
  CursorPaginationResult,
  executeWithCursorPagination,
} from '@docmost/db/pagination/cursor-pagination';
import { PagePermissionMember } from './types/page-permission.types';
import { CacheOptions } from '../../../common/helpers/with-cache';
import { PagePermissionRole } from '../../../common/helpers/types/permission';

export { PagePermissionMember } from './types/page-permission.types';

@Injectable()
export class PagePermissionRepo {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly groupRepo: GroupRepo,
  ) {}

  async findPageAccessByPageId(
    pageId: string,
    trx?: KyselyTransaction,
  ): Promise<PageAccess | undefined> {
    const db = dbOrTx(this.db, trx);
    return db
      .selectFrom('pageAccess')
      .selectAll()
      .where('pageId', '=', pageId)
      .executeTakeFirst();
  }

  async insertPageAccess(
    data: InsertablePageAccess,
    trx?: KyselyTransaction,
  ): Promise<PageAccess> {
    const db = dbOrTx(this.db, trx);
    return db
      .insertInto('pageAccess')
      .values(data)
      .returningAll()
      .executeTakeFirst();
  }

  async deletePageAccess(
    pageId: string,
    trx?: KyselyTransaction,
  ): Promise<void> {
    const db = dbOrTx(this.db, trx);
    await db.deleteFrom('pageAccess').where('pageId', '=', pageId).execute();
  }

  async insertPagePermissions(
    permissions: InsertablePagePermission[],
    trx?: KyselyTransaction,
  ): Promise<void> {
    if (permissions.length === 0) return;
    const db = dbOrTx(this.db, trx);
    await db.insertInto('pagePermissions').values(permissions).execute();
  }

  /**
   * Give each page without its own restriction a copy of its nearest restricted
   * ancestor's, so it keeps its audience when detached from its parent.
   */
  async copyInheritedRestriction(
    pageIds: string[],
    trx?: KyselyTransaction,
  ): Promise<void> {
    if (pageIds.length === 0) return;
    await sql`
      WITH RECURSIVE ancestors AS (
        SELECT pages.id AS page_id, pages.parent_page_id AS ancestor_id, 1 AS depth
        FROM pages
        WHERE pages.id = ANY(${pageIds}::uuid[])
          AND NOT EXISTS (
            SELECT 1 FROM page_access WHERE page_access.page_id = pages.id
          )
        UNION ALL
        SELECT ancestors.page_id, parent.parent_page_id, ancestors.depth + 1
        FROM ancestors
        JOIN pages AS parent ON parent.id = ancestors.ancestor_id
      ),
      nearest AS (
        SELECT DISTINCT ON (ancestors.page_id)
          ancestors.page_id,
          page_access.id AS page_access_id,
          page_access.access_level,
          page_access.creator_id
        FROM ancestors
        JOIN page_access ON page_access.page_id = ancestors.ancestor_id
        ORDER BY ancestors.page_id, ancestors.depth
      ),
      copied AS (
        INSERT INTO page_access (page_id, workspace_id, space_id, access_level, creator_id)
        SELECT nearest.page_id, pages.workspace_id, pages.space_id, nearest.access_level, nearest.creator_id
        FROM nearest
        JOIN pages ON pages.id = nearest.page_id
        RETURNING id, page_id
      )
      INSERT INTO page_permissions (page_access_id, user_id, group_id, role, added_by_id)
      SELECT copied.id, page_permissions.user_id, page_permissions.group_id,
        page_permissions.role, page_permissions.added_by_id
      FROM copied
      JOIN nearest ON nearest.page_id = copied.page_id
      JOIN page_permissions ON page_permissions.page_access_id = nearest.page_access_id
    `.execute(dbOrTx(this.db, trx));
  }

  /**
   * Restrict each page like its source page, with writerId as a writer.
   * Returns how many pages were restricted.
   */
  async copyRestrictions(
    copies: { sourcePageId: string; pageId: string }[],
    opts: {
      spaceId: string;
      workspaceId: string;
      writerId: string;
    },
    trx?: KyselyTransaction,
  ): Promise<number> {
    if (copies.length === 0) return 0;

    // one statement, so the copy sees a single snapshot and no row passes through the app
    const { rows } = await sql<{ restricted: number }>`
      WITH sources AS (
        SELECT copies.page_id, page_access.id AS page_access_id, page_access.access_level
        FROM unnest(
          ${copies.map((copy) => copy.sourcePageId)}::uuid[],
          ${copies.map((copy) => copy.pageId)}::uuid[]
        ) AS copies(source_page_id, page_id)
        JOIN page_access ON page_access.page_id = copies.source_page_id
      ),
      copied AS (
        INSERT INTO page_access (page_id, workspace_id, space_id, access_level, creator_id)
        SELECT sources.page_id, ${opts.workspaceId}::uuid, ${opts.spaceId}::uuid,
          sources.access_level, ${opts.writerId}::uuid
        FROM sources
        RETURNING id, page_id
      ),
      writers AS (
        INSERT INTO page_permissions (page_access_id, user_id, role, added_by_id)
        SELECT copied.id, ${opts.writerId}::uuid, ${PagePermissionRole.WRITER}, ${opts.writerId}::uuid
        FROM copied
      ),
      entries AS (
        INSERT INTO page_permissions (page_access_id, user_id, group_id, role, added_by_id)
        SELECT copied.id, page_permissions.user_id, page_permissions.group_id,
          page_permissions.role, ${opts.writerId}::uuid
        FROM copied
        JOIN sources ON sources.page_id = copied.page_id
        JOIN page_permissions ON page_permissions.page_access_id = sources.page_access_id
        WHERE (page_permissions.user_id IS NULL OR page_permissions.user_id <> ${opts.writerId}::uuid)
      )
      SELECT count(*)::int AS restricted FROM copied
    `.execute(dbOrTx(this.db, trx));

    return rows[0].restricted;
  }

  async findPagePermissionByUserId(
    pageAccessId: string,
    userId: string,
    trx?: KyselyTransaction,
  ): Promise<PagePermission | undefined> {
    const db = dbOrTx(this.db, trx);
    return db
      .selectFrom('pagePermissions')
      .selectAll()
      .where('pageAccessId', '=', pageAccessId)
      .where('userId', '=', userId)
      .executeTakeFirst();
  }

  async findPagePermissionByGroupId(
    pageAccessId: string,
    groupId: string,
    trx?: KyselyTransaction,
  ): Promise<PagePermission | undefined> {
    const db = dbOrTx(this.db, trx);
    return db
      .selectFrom('pagePermissions')
      .selectAll()
      .where('pageAccessId', '=', pageAccessId)
      .where('groupId', '=', groupId)
      .executeTakeFirst();
  }

  async getPageIdsByGroupIds(
    groupIds: string[],
    opts?: { trx?: KyselyTransaction },
  ): Promise<string[]> {
    if (groupIds.length === 0) return [];
    const rows = await dbOrTx(this.db, opts?.trx)
      .selectFrom('pagePermissions')
      .innerJoin('pageAccess', 'pageAccess.id', 'pagePermissions.pageAccessId')
      .select('pageAccess.pageId')
      .distinct()
      .where('pagePermissions.groupId', 'in', groupIds)
      .execute();

    return rows.map((row) => row.pageId);
  }

  async deletePagePermissionByUserId(
    pageAccessId: string,
    userId: string,
    trx?: KyselyTransaction,
  ): Promise<void> {
    const db = dbOrTx(this.db, trx);
    await db
      .deleteFrom('pagePermissions')
      .where('pageAccessId', '=', pageAccessId)
      .where('userId', '=', userId)
      .execute();
  }

  async deletePagePermissionByGroupId(
    pageAccessId: string,
    groupId: string,
    trx?: KyselyTransaction,
  ): Promise<void> {
    const db = dbOrTx(this.db, trx);
    await db
      .deleteFrom('pagePermissions')
      .where('pageAccessId', '=', pageAccessId)
      .where('groupId', '=', groupId)
      .execute();
  }

  async deletePagePermissionsByUserIds(
    pageAccessId: string,
    userIds: string[],
    trx?: KyselyTransaction,
  ): Promise<void> {
    if (userIds.length === 0) return;
    const db = dbOrTx(this.db, trx);
    await db
      .deleteFrom('pagePermissions')
      .where('pageAccessId', '=', pageAccessId)
      .where('userId', 'in', userIds)
      .execute();
  }

  async deletePagePermissionsByGroupIds(
    pageAccessId: string,
    groupIds: string[],
    trx?: KyselyTransaction,
  ): Promise<void> {
    if (groupIds.length === 0) return;
    const db = dbOrTx(this.db, trx);
    await db
      .deleteFrom('pagePermissions')
      .where('pageAccessId', '=', pageAccessId)
      .where('groupId', 'in', groupIds)
      .execute();
  }

  async updatePagePermissionRole(
    pageAccessId: string,
    role: string,
    opts: { userId?: string; groupId?: string },
    trx?: KyselyTransaction,
  ): Promise<void> {
    const db = dbOrTx(this.db, trx);
    let query = db
      .updateTable('pagePermissions')
      .set({ role, updatedAt: new Date() })
      .where('pageAccessId', '=', pageAccessId);

    if (opts.userId) {
      query = query.where('userId', '=', opts.userId);
    } else if (opts.groupId) {
      query = query.where('groupId', '=', opts.groupId);
    }

    await query.execute();
  }

  async countWritersByPageAccessId(
    pageAccessId: string,
    opts?: { trx?: KyselyTransaction },
  ): Promise<number> {
    const db = dbOrTx(this.db, opts?.trx);
    const result = await db
      .selectFrom('pagePermissions')
      .select((eb) => eb.fn.count('id').as('count'))
      .where('pageAccessId', '=', pageAccessId)
      .where('role', '=', 'writer')
      .executeTakeFirst();
    return Number(result?.count ?? 0);
  }

  async getPagePermissionsPaginated(
    pageAccessId: string,
    pagination: PaginationOptions,
    opts?: { adminView?: boolean },
  ): Promise<CursorPaginationResult<PagePermissionMember>> {
    let baseQuery = this.db
      .selectFrom('pagePermissions')
      .leftJoin('users', 'users.id', 'pagePermissions.userId')
      .leftJoin('groups', 'groups.id', 'pagePermissions.groupId')
      .select([
        'pagePermissions.id',
        'pagePermissions.role',
        'pagePermissions.createdAt',
        'users.id as userId',
        'users.name as userName',
        'users.avatarUrl as userAvatarUrl',
        'users.email as userEmail',
        'groups.id as groupId',
        'groups.name as groupName',
        'groups.isDefault as groupIsDefault',
      ])
      .select((eb) => this.groupRepo.withMemberCount(eb, opts))
      .select((eb) =>
        eb
          .case()
          .when('groups.id', 'is not', null)
          .then(1)
          .else(0)
          .end()
          .as('isGroup'),
      )
      .where('pageAccessId', '=', pageAccessId);

    if (pagination.query) {
      baseQuery = baseQuery.where((eb) =>
        eb(
          sql`f_unaccent(users.name)`,
          'ilike',
          sql`f_unaccent(${'%' + pagination.query + '%'})`,
        )
          .or(
            sql`users.email`,
            'ilike',
            sql`f_unaccent(${'%' + pagination.query + '%'})`,
          )
          .or(
            sql`f_unaccent(groups.name)`,
            'ilike',
            sql`f_unaccent(${'%' + pagination.query + '%'})`,
          ),
      );
    }

    const query = this.db.selectFrom(baseQuery.as('sub')).selectAll('sub');
    const result = await executeWithCursorPagination(query, {
      perPage: pagination.limit,
      cursor: pagination.cursor,
      beforeCursor: pagination.beforeCursor,
      fields: [
        { expression: 'sub.isGroup', direction: 'desc', key: 'isGroup' },
        { expression: 'sub.id', direction: 'asc', key: 'id' },
      ],
      parseCursor: (cursor) => ({
        isGroup: parseInt(cursor.isGroup, 10),
        id: cursor.id,
      }),
    });

    const items: PagePermissionMember[] = result.items.map((member) => {
      if (member.userId) {
        return {
          id: member.userId,
          name: member.userName,
          email: member.userEmail,
          avatarUrl: member.userAvatarUrl,
          type: 'user' as const,
          role: member.role,
          createdAt: member.createdAt,
        };
      } else {
        return {
          id: member.groupId,
          name: member.groupName,
          memberCount: member.memberCount as number,
          isDefault: member.groupIsDefault,
          type: 'group' as const,
          role: member.role,
          createdAt: member.createdAt,
        };
      }
    });

    return { items, meta: result.meta };
  }

  async getUserPagePermission(
    userId: string,
    pageId: string,
  ): Promise<{ role: string } | undefined> {
    const result = await this.db
      .selectFrom('pageAccess')
      .innerJoin(
        'pagePermissions',
        'pagePermissions.pageAccessId',
        'pageAccess.id',
      )
      .select(['pagePermissions.role'])
      .where('pageAccess.pageId', '=', pageId)
      .where('pagePermissions.userId', '=', userId)
      .unionAll(
        this.db
          .selectFrom('pageAccess')
          .innerJoin(
            'pagePermissions',
            'pagePermissions.pageAccessId',
            'pageAccess.id',
          )
          .innerJoin(
            'groupUsers',
            'groupUsers.groupId',
            'pagePermissions.groupId',
          )
          .select(['pagePermissions.role'])
          .where('pageAccess.pageId', '=', pageId)
          .where('groupUsers.userId', '=', userId),
      )
      .executeTakeFirst();

    return result;
  }

  async findRestrictedAncestor(pageId: string): Promise<
    | {
        pageAccessId: string;
        pageId: string;
        accessLevel: string;
        depth: number;
      }
    | undefined
  > {
    return this.db
      .withRecursive('ancestors', (qb) =>
        qb
          .selectFrom('pages')
          .select([
            'pages.id as ancestorId',
            'pages.parentPageId',
            sql<number>`0`.as('depth'),
          ])
          .where('pages.id', '=', pageId)
          .unionAll((eb) =>
            eb
              .selectFrom('pages')
              .innerJoin('ancestors', 'ancestors.parentPageId', 'pages.id')
              .select([
                'pages.id as ancestorId',
                'pages.parentPageId',
                sql<number>`ancestors.depth + 1`.as('depth'),
              ]),
          ),
      )
      .selectFrom('ancestors')
      .innerJoin('pageAccess', 'pageAccess.pageId', 'ancestors.ancestorId')
      .select([
        'pageAccess.id as pageAccessId',
        'pageAccess.pageId',
        'pageAccess.accessLevel',
        'ancestors.depth',
      ])
      .orderBy('ancestors.depth', 'asc')
      .executeTakeFirst();
  }

  /**
   * Check if user can access a page by verifying they have permission on ALL restricted ancestors.
   */
  async canUserAccessPage(
    userId: string,
    pageId: string,
    opts?: CacheOptions,
  ): Promise<boolean> {
    const { canAccess } = await this.canUserEditPage(userId, pageId, opts);
    return canAccess;
  }

  async canUserEditPage(userId: string, pageId: string, _opts?: CacheOptions) {
    const { hasAnyRestriction, canAccess, canEdit } =
      await this.getUserPageAccessLevel(userId, pageId);
    return { hasAnyRestriction, canAccess, canEdit };
  }

  async getUserPageAccessLevel(userId: string, pageId: string) {
    const { rows } = await sql<{
      role: string;
      scoped: boolean;
      direct: boolean;
      inherited: boolean;
      canTraverse: boolean;
      pageWriter: boolean;
    }>`
      WITH RECURSIVE ancestors AS (
        SELECT id, parent_page_id, 0 AS depth FROM pages WHERE id = ${pageId}::uuid
        UNION ALL
        SELECT p.id, p.parent_page_id, a.depth + 1
        FROM pages p JOIN ancestors a ON a.parent_page_id = p.id
      ), permissions AS (
        SELECT bool_or(a.depth = 0) AS direct, bool_or(a.depth > 0) AS inherited,
          bool_and(pp.id IS NOT NULL) AS "canTraverse",
          (array_agg(pp.role ORDER BY a.depth, pp.role DESC NULLS LAST))[1] = 'writer' AS "pageWriter"
        FROM ancestors a JOIN page_access pa ON pa.page_id = a.id
        LEFT JOIN page_permissions pp ON pp.page_access_id = pa.id AND (
          pp.user_id = ${userId}::uuid OR
          pp.group_id IN (SELECT group_id FROM group_users WHERE user_id = ${userId}::uuid)
        )
      )
      SELECT m.role, m.scoped, permissions.*
      FROM pages p JOIN effective_space_members m ON m.space_id = p.space_id
      CROSS JOIN permissions WHERE p.id = ${pageId}::uuid AND m.user_id = ${userId}::uuid
    `.execute(this.db);
    const row = rows[0];
    const hasDirectRestriction = Boolean(row?.direct);
    const hasInheritedRestriction = Boolean(row?.inherited);
    const hasAnyRestriction = hasDirectRestriction || hasInheritedRestriction;
    const canAccess = !!row && (!hasAnyRestriction || row.canTraverse);
    // Existing unscoped space readers can hold a writer grant on a restricted page.
    const canEdit =
      canAccess &&
      (hasAnyRestriction
        ? row.pageWriter && (row.role !== 'reader' || !row.scoped)
        : row.role !== 'reader');
    return {
      hasDirectRestriction, hasInheritedRestriction, hasAnyRestriction, canAccess, canEdit,
    };
  }

  async filterAccessiblePageIds(opts: {
    pageIds: string[];
    userId: string;
    spaceId?: string;
  }): Promise<string[]> {
    const { pageIds, userId, spaceId } = opts;
    if (pageIds.length === 0) return [];

    const rows = await this.db
      .selectFrom('pages')
      .innerJoin(
        'effectiveSpaceMembers',
        'effectiveSpaceMembers.spaceId',
        'pages.spaceId',
      )
      .select('pages.id')
      .where('effectiveSpaceMembers.userId', '=', userId)
      .where(sql<SqlBool>`pages.id = ANY(${pageIds}::uuid[])`)
      .$if(!!spaceId, (qb) => qb.where('pages.spaceId', '=', spaceId))
      .where(this.canUserAccessPageExpression(userId))
      .execute();
    return rows.map((row) => row.id);
  }

  // filterAccessiblePageIds for the outer unaliased `pages` row; inner aliases must not shadow it
  canUserAccessPageExpression(userId: string): RawBuilder<SqlBool> {
    return sql<SqlBool>`not exists (
      with recursive ancestors as (
        select p.id, p.parent_page_id from pages p where p.id = pages.id
        union
        select p.id, p.parent_page_id from pages p
        join ancestors a on p.id = a.parent_page_id
      )
      select 1 from ancestors a
      join page_access pa on pa.page_id = a.id
      where not exists (
        select 1 from page_permissions pp
        where pp.page_access_id = pa.id
          and (pp.user_id = ${userId}
            or pp.group_id in (select gu.group_id from group_users gu where gu.user_id = ${userId}))
      )
    )`;
  }

  async filterAccessiblePageIdsWithPermissions(
    pageIds: string[],
    userId: string,
  ): Promise<Array<{ id: string; canEdit: boolean }>> {
    if (pageIds.length === 0) return [];

    const results = await this.db
      .withRecursive('allAncestors', (qb) =>
        qb
          .selectFrom('pages')
          .select([
            'pages.id as pageId',
            'pages.id as ancestorId',
            'pages.parentPageId',
            sql<number>`0`.as('depth'),
          ])
          .where(sql<SqlBool>`pages.id = ANY(${pageIds}::uuid[])`)
          .unionAll((eb) =>
            eb
              .selectFrom('pages')
              .innerJoin(
                'allAncestors',
                'allAncestors.parentPageId',
                'pages.id',
              )
              .select([
                'allAncestors.pageId',
                'pages.id as ancestorId',
                'pages.parentPageId',
                sql<number>`all_ancestors.depth + 1`.as('depth'),
              ]),
          ),
      )
      .selectFrom('pages')
      .innerJoin(
        'effectiveSpaceMembers',
        'effectiveSpaceMembers.spaceId',
        'pages.spaceId',
      )
      .where('effectiveSpaceMembers.userId', '=', userId)
      .select('pages.id')
      .select((eb) =>
        eb
          .case()
          .when(eb.and([
            eb('effectiveSpaceMembers.role', '=', 'reader'),
            eb('effectiveSpaceMembers.scoped', '=', true),
          ]))
          .then(false)
          // no restricted ancestors for this page → defer to space
          .when(
            eb.not(
              eb.exists(
                eb
                  .selectFrom('allAncestors')
                  .innerJoin(
                    'pageAccess',
                    'pageAccess.pageId',
                    'allAncestors.ancestorId',
                  )
                  .select('pageAccess.id')
                  .whereRef('allAncestors.pageId', '=', 'pages.id'),
              ),
            ),
          )
          .then(eb('effectiveSpaceMembers.role', '!=', 'reader'))
          // nearest restricted ancestor has writer for this user
          .when(
            eb.exists(
              eb
                .selectFrom('pagePermissions')
                .select('pagePermissions.id')
                .where('pagePermissions.role', '=', 'writer')
                .where(
                  'pagePermissions.pageAccessId',
                  '=',
                  sql<string>`(
                    SELECT pa.id FROM all_ancestors aa
                    JOIN page_access pa ON pa.page_id = aa.ancestor_id
                    WHERE aa.page_id = pages.id
                    ORDER BY aa.depth ASC
                    LIMIT 1
                  )`,
                )
                .where((eb2) =>
                  eb2.or([
                    eb2('pagePermissions.userId', '=', userId),
                    eb2(
                      'pagePermissions.groupId',
                      'in',
                      this.userGroupIdsSubquery(eb2, userId),
                    ),
                  ]),
                ),
            ),
          )
          .then(true)
          .else(false)
          .end()
          .as('canEdit'),
      )
      .where(sql<SqlBool>`pages.id = ANY(${pageIds}::uuid[])`)
      // view filter: no restricted ancestor without any permission
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom('allAncestors')
              .innerJoin(
                'pageAccess',
                'pageAccess.pageId',
                'allAncestors.ancestorId',
              )
              .leftJoin('pagePermissions', (join) =>
                join
                  .onRef('pagePermissions.pageAccessId', '=', 'pageAccess.id')
                  .on((eb) =>
                    eb.or([
                      eb('pagePermissions.userId', '=', userId),
                      eb(
                        'pagePermissions.groupId',
                        'in',
                        this.userGroupIdsSubquery(eb, userId),
                      ),
                    ]),
                  ),
              )
              .select('pageAccess.pageId')
              .whereRef('allAncestors.pageId', '=', 'pages.id')
              .where('pagePermissions.id', 'is', null),
          ),
        ),
      )
      .execute();

    return results.map((r) => ({ id: r.id, canEdit: Boolean(r.canEdit) }));
  }

  /**
   * Check if a page or any of its ancestors has restrictions.
   * Used to determine if page-level permission checks are needed.
   */
  async hasRestrictedAncestor(pageId: string): Promise<boolean> {
    const result = await this.db
      .withRecursive('ancestors', (qb) =>
        qb
          .selectFrom('pages')
          .select(['pages.id as ancestorId', 'pages.parentPageId'])
          .where('pages.id', '=', pageId)
          .unionAll((eb) =>
            eb
              .selectFrom('pages')
              .innerJoin('ancestors', 'ancestors.parentPageId', 'pages.id')
              .select(['pages.id as ancestorId', 'pages.parentPageId']),
          ),
      )
      .selectFrom('ancestors')
      .innerJoin('pageAccess', 'pageAccess.pageId', 'ancestors.ancestorId')
      .select('pageAccess.id')
      .executeTakeFirst();

    return !!result;
  }

  /**
   * Check if any page in a space has restrictions.
   * Used as a quick check to skip heavy permission filtering when no restrictions exist.
   */
  async hasRestrictedPagesInSpace(
    spaceId: string,
    opts?: { trx?: KyselyTransaction },
  ): Promise<boolean> {
    const result = await dbOrTx(this.db, opts?.trx)
      .selectNoFrom((eb) =>
        eb
          .exists(
            eb
              .selectFrom('pageAccess')
              .select(sql`1`.as('one'))
              .where('pageAccess.spaceId', '=', spaceId),
          )
          .as('exists'),
      )
      .executeTakeFirst();

    return Boolean(result?.exists);
  }

  /**
   * Given a list of parent page IDs, return which ones have at least one accessible child.
   * Efficient batch query for sidebar hasChildren calculation.
   */
  async getParentIdsWithAccessibleChildren(
    parentIds: string[],
    userId: string,
  ): Promise<string[]> {
    if (parentIds.length === 0) return [];

    const results = await this.db
      .withRecursive('childAncestors', (qb) =>
        qb
          .selectFrom('pages as child')
          .select([
            'child.id as childId',
            'child.id as ancestorId',
            'child.parentPageId as ancestorParentId',
          ])
          .where('child.parentPageId', 'in', parentIds)
          .where('child.deletedAt', 'is', null)
          .unionAll((eb) =>
            eb
              .selectFrom('pages')
              .innerJoin(
                'childAncestors',
                'childAncestors.ancestorParentId',
                'pages.id',
              )
              .select([
                'childAncestors.childId',
                'pages.id as ancestorId',
                'pages.parentPageId as ancestorParentId',
              ]),
          ),
      )
      .selectFrom('pages as child')
      .select('child.parentPageId')
      .distinct()
      .where('child.parentPageId', 'in', parentIds)
      .where('child.deletedAt', 'is', null)
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom('childAncestors')
              .innerJoin(
                'pageAccess',
                'pageAccess.pageId',
                'childAncestors.ancestorId',
              )
              .leftJoin('pagePermissions', (join) =>
                join
                  .onRef('pagePermissions.pageAccessId', '=', 'pageAccess.id')
                  .on((eb) =>
                    eb.or([
                      eb('pagePermissions.userId', '=', userId),
                      eb(
                        'pagePermissions.groupId',
                        'in',
                        this.userGroupIdsSubquery(eb, userId),
                      ),
                    ]),
                  ),
              )
              .select('pageAccess.pageId')
              .whereRef('childAncestors.childId', '=', 'child.id')
              .where('pagePermissions.id', 'is', null),
          ),
        ),
      )
      .execute();

    return results.map((r) => r.parentPageId);
  }

  /**
   * Get all page IDs within a subtree that are restricted OR are descendants of restricted pages.
   * Used to filter pages from public shares - if a page is restricted, it and all its
   * children should be hidden.
   */
  async getRestrictedSubtreeIds(rootPageId: string): Promise<string[]> {
    const results = await this.db
      .withRecursive('descendants', (qb) =>
        qb
          .selectFrom('pages')
          .select(['pages.id as descendantId', 'pages.parentPageId'])
          .where('pages.id', '=', rootPageId)
          .unionAll((eb) =>
            eb
              .selectFrom('pages')
              .innerJoin(
                'descendants',
                'descendants.descendantId',
                'pages.parentPageId',
              )
              .select(['pages.id as descendantId', 'pages.parentPageId'])
              .where('pages.deletedAt', 'is', null),
          ),
      )
      .withRecursive('descendantAncestors', (qb) =>
        qb
          .selectFrom('descendants')
          .innerJoin('pages', 'pages.id', 'descendants.descendantId')
          .select([
            'descendants.descendantId',
            'pages.id as ancestorId',
            'pages.parentPageId as ancestorParentId',
          ])
          .unionAll((eb) =>
            eb
              .selectFrom('pages')
              .innerJoin(
                'descendantAncestors',
                'descendantAncestors.ancestorParentId',
                'pages.id',
              )
              .select([
                'descendantAncestors.descendantId',
                'pages.id as ancestorId',
                'pages.parentPageId as ancestorParentId',
              ]),
          ),
      )
      .selectFrom('descendantAncestors')
      .innerJoin(
        'pageAccess',
        'pageAccess.pageId',
        'descendantAncestors.ancestorId',
      )
      .select('descendantAncestors.descendantId')
      .distinct()
      .execute();

    return results.map((r) => r.descendantId);
  }

  /**
   * Given a pageId and a set of candidate userIds, return the subset who can
   * access the page (have permission on ALL restricted ancestors).
   * Each candidate also needs effective access to the page’s space.
   */
  async getUserIdsWithPageAccess(
    pageId: string,
    userIds: string[],
  ): Promise<string[]> {
    if (userIds.length === 0) return [];

    const results = await sql<{ userId: string }>`
      WITH RECURSIVE ancestors AS (
        SELECT id AS ancestor_id, parent_page_id
        FROM pages
        WHERE id = ${pageId}::uuid
        UNION ALL
        SELECT p.id, p.parent_page_id
        FROM pages p
        JOIN ancestors a ON a.parent_page_id = p.id
      )
      SELECT cu.user_id AS "userId"
      FROM effective_space_members cu
      JOIN pages p ON p.space_id = cu.space_id
      WHERE p.id = ${pageId}::uuid AND cu.user_id = ANY(${userIds}::uuid[])
        AND NOT EXISTS (
        SELECT 1
        FROM ancestors a
        JOIN page_access pa ON pa.page_id = a.ancestor_id
        LEFT JOIN page_permissions pp ON pp.page_access_id = pa.id
          AND (
            pp.user_id = cu.user_id
            OR pp.group_id IN (
              SELECT gu.group_id FROM group_users gu WHERE gu.user_id = cu.user_id
            )
          )
        WHERE pp.id IS NULL
      )
    `.execute(this.db);

    return results.rows.map((r) => r.userId);
  }

  private userGroupIdsSubquery(
    eb: ExpressionBuilder<any, keyof DB>,
    userId: string,
  ) {
    return eb
      .selectFrom('groupUsers')
      .select('groupUsers.groupId')
      .where('groupUsers.userId', '=', userId);
  }
}
