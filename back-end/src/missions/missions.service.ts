import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { Sequelize } from 'sequelize-typescript';
import { Mission, type MissionStatus } from './mission.model.js';
import { type PaginationFilterDto } from '../pagination/pagination.js';
import { cast, col, fn, Op, where, type Order, type Transaction, type WhereOptions } from 'sequelize';
import { ConversationCacheService } from '../messaging/conversation-cache.service.js';
import { CacheService } from '../cache/cache.service.js';
import { MissionCategoriesRepository } from './mission-categories.repository.js';
import type { MissionFeedDto } from './dto/mission.dto.js';

export const missionPageSize = 12;
const ownedMissionsKey = (authorId: number) => `missions:owner:page:${authorId}`;
const feedKey = (categoryId?: number) => `missions:feed:recent:v2:${categoryId ?? 'all'}`;
const ownedMissionsTtl = 300;
const feedTtl = 30;
const missionDetailKey = (id: number) => `missions:detail:${id}`;
type MissionCacheScope = Pick<Mission, 'id' | 'authorId' | 'categoryId'>;
const accents = 'àáâäãåçéèêëíìîïñóòôöõúùûüýÿ';
const plainLetters = accents.normalize('NFD').replace(/\p{M}/gu, '');
const feedOrder: Record<NonNullable<MissionFeedDto['sort']>, Order> = {
  recent: [['createdAt', 'DESC'], ['id', 'DESC']],
  oldest: [['createdAt', 'ASC'], ['id', 'ASC']],
  'price-asc': [['price', 'ASC'], ['id', 'DESC']],
  'price-desc': [['price', 'DESC'], ['id', 'DESC']],
};

function containsText(column: 'title' | 'description' | 'location', text: string) {
  const term = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  if (!term) return;
  const normalizedColumn = fn('translate', fn('lower', col(column)), accents, plainLetters);
  return where(fn('strpos', normalizedColumn, term), { [Op.gt]: 0 });
}

@Injectable()
export class MissionsService {
  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    @InjectModel(Mission)
    private readonly missionModel: typeof Mission,
    private readonly conversationCache: ConversationCacheService,
    private readonly cache: CacheService,
    private readonly categories: MissionCategoriesRepository,
  ) {}

  async findAll(filters: PaginationFilterDto): Promise<Mission[]> {
    return this.missionModel.findAll({
      limit: filters.limit,
      offset: (filters.page - 1) * filters.limit,
      order: filters.sortBy
        ? [[filters.sortBy, filters.sortOrder || 'ASC']]
        : undefined,
    });
  }

  findPage(page: number, pageSize: number, authorId?: number): Promise<{ rows: Mission[]; count: number }> {
    return this.missionModel.findAndCountAll({
      where: authorId === undefined ? undefined : { authorId },
      order: [['id', 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });
  }

  async findFeedPage(filters: MissionFeedDto, cursor?: { id: number; value: string }) {
    const categoryIds = filters.categories ?? [];
    const canCache = !cursor && (filters.sort ?? 'recent') === 'recent'
      && !filters.q && !filters.city && !filters.postalCode && categoryIds.length <= 1;
    const load = () => this.loadFeedPage(filters, cursor);
    const { rows, hasMore } = canCache
      ? await this.cache.getOrSet(feedKey(categoryIds[0]), load, feedTtl, { module: 'missions' })
      : await load();
    return {
      rows: rows.map(({ data, value }) => ({
        mission: this.missionModel.build(data, { isNewRecord: false }),
        value,
      })),
      hasMore,
    };
  }

  private async loadFeedPage(filters: MissionFeedDto, cursor?: { id: number; value: string }) {
    const conditions: WhereOptions[] = [{ status: { [Op.ne]: 'COMPLETED' } }];
    for (const word of new Set(filters.q?.split(/\s+/u) ?? [])) {
      const title = containsText('title', word);
      const description = containsText('description', word);
      if (title && description) conditions.push({ [Op.or]: [title, description] });
    }
    if (filters.city) {
      const city = containsText('location', filters.city);
      if (city) conditions.push(city);
    }
    if (filters.postalCode) {
      conditions.push({ location: { [Op.regexp]: `(^|[^0-9])${filters.postalCode}([^0-9]|$)` } });
    }
    if (filters.categories?.length) conditions.push({ categoryId: { [Op.in]: filters.categories } });

    const sort = filters.sort ?? 'recent';
    const byPrice = sort.startsWith('price');
    if (cursor) {
      const value = byPrice ? cursor.value : cast(cursor.value, 'timestamptz');
      const field = col(byPrice ? 'price' : 'created_at');
      const comparison = sort === 'oldest' || sort === 'price-asc' ? Op.gt : Op.lt;
      conditions.push({ [Op.or]: [
        where(field, comparison, value),
        { [Op.and]: [where(field, Op.eq, value), { id: { [sort === 'oldest' ? Op.gt : Op.lt]: cursor.id } }] },
      ] });
    }
    const rows = await this.missionModel.findAll({
      where: { [Op.and]: conditions },
      order: feedOrder[sort],
      attributes: byPrice ? undefined : {
        include: [[fn('to_char', fn('timezone', 'UTC', col('created_at')), 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'cursorTimestamp']],
      },
      limit: missionPageSize + 1,
    });
    return {
      rows: rows.slice(0, missionPageSize).map((mission) => {
        const { cursorTimestamp, ...data } = mission.get({ plain: true });
        return { data, value: byPrice ? String(mission.price) : String(cursorTimestamp) };
      }),
      hasMore: rows.length > missionPageSize,
    };
  }

  async findOne(id: number): Promise<Mission | null> {
    const data = await this.cache.getOrSet(missionDetailKey(id), async () => {
      const row = await this.missionModel.findByPk(id);
      return row?.get({ plain: true }) ?? null;
    }, 60, { module: 'missions' });
    return data ? this.missionModel.build(data, { isNewRecord: false }) : null;
  }

  async findOwnedPage(authorId: number, page: number, pageSize = missionPageSize) {
    const load = async () => {
      const { rows, count } = await this.findPage(page, pageSize, authorId);
      return { rows: rows.map((row) => row.get({ plain: true })), count };
    };
    const { rows, count } = page === 1 && pageSize === missionPageSize
      ? await this.cache.getOrSet(ownedMissionsKey(authorId), load, ownedMissionsTtl, { module: 'missions' })
      : await load();
    return {
      rows: rows.map((data) => this.missionModel.build(data, { isNewRecord: false })),
      count,
    };
  }

  private invalidatePages(...scopes: MissionCacheScope[]) {
    const keys = new Set([feedKey()]);
    for (const { id, authorId, categoryId } of scopes) {
      keys.add(missionDetailKey(id));
      keys.add(ownedMissionsKey(authorId));
      if (categoryId != null) keys.add(feedKey(categoryId));
    }
    return this.cache.invalidate(...keys);
  }

  async create(mission: Partial<Mission>, transaction?: Transaction): Promise<Mission> {
    if (mission.categoryId != null) await this.categories.requireExisting(mission.categoryId, transaction);
    const created = await this.missionModel.create(mission, { transaction });
    if (transaction) {
      const { id, authorId, categoryId } = created;
      transaction.afterCommit(() => this.invalidatePages({ id, authorId, categoryId }));
    } else {
      await this.invalidatePages(created);
    }
    return created;
  }

  async update(id: number, mission: Partial<Mission>, authorId?: number): Promise<Mission | null> {
    const updated = await this.updateMission(id, mission, authorId);
    if (updated) await this.conversationCache.invalidateForMission(id);
    return updated;
  }

  updateStatus(id: number, status: MissionStatus, authorId: number): Promise<Mission | null> {
    return this.updateMission(id, { status }, authorId);
  }

  private async updateMission(id: number, changes: Partial<Mission>, authorId?: number) {
    const result = await this.sequelize.transaction(async (transaction) => {
      if (changes.categoryId != null) await this.categories.requireExisting(changes.categoryId, transaction);
      const mission = await this.findForUpdate(id, authorId, transaction);
      if (!mission) return null;
      const previous = { id, authorId: mission.authorId, categoryId: mission.categoryId };
      const updated = await mission.update(changes, { transaction });
      return { previous, updated };
    });
    if (!result) return null;
    await this.invalidatePages(result.previous, result.updated);
    return result.updated;
  }

  async delete(id: number, authorId?: number): Promise<boolean> {
    const deleted = await this.sequelize.transaction(async (transaction) => {
      const mission = await this.findForUpdate(id, authorId, transaction);
      if (!mission) return null;
      await mission.destroy({ transaction });
      return mission;
    });
    if (!deleted) return false;
    await Promise.all([
      this.invalidatePages(deleted),
      this.conversationCache.invalidateForMission(id),
    ]);
    return true;
  }

  private findForUpdate(id: number, authorId: number | undefined, transaction: Transaction) {
    return this.missionModel.findOne({
      where: authorId === undefined ? { id } : { id, authorId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  }
}
