import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Mission, type MissionStatus } from './mission.model.js';
import { type PaginationFilterDto } from '../pagination/pagination.js';
import { col, fn, Op, where, type Order, type Transaction, type WhereOptions } from 'sequelize';
import { ConversationCacheService } from '../messaging/conversation-cache.service.js';
import { CacheService } from '../cache/cache.service.js';
import { MissionCategoriesRepository } from './mission-categories.repository.js';
import type { MissionFeedDto } from './dto/mission.dto.js';

const ownedMissionsKey = (authorId: number) => `missions:owner:v2:${authorId}`;
const ownedMissionsTtl = 24 * 60 * 60;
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

  findFeedPage(page: number, pageSize: number, filters: MissionFeedDto) {
    const conditions: WhereOptions[] = [];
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

    return this.missionModel.findAndCountAll({
      where: conditions.length ? { [Op.and]: conditions } : undefined,
      order: feedOrder[filters.sort ?? 'recent'],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });
  }

  async findOne(id: number): Promise<Mission | null> {
    return this.missionModel.findByPk(id);
  }

  async findOwnedPage(authorId: number, page: number, pageSize: number) {
    const missions = await this.cache.getOrSet(ownedMissionsKey(authorId), async () => {
      const rows = await this.missionModel.findAll({ where: { authorId }, order: [['id', 'DESC']] });
      return rows.map((row) => row.get({ plain: true }));
    }, ownedMissionsTtl, { protectInvalidation: true });
    const offset = (page - 1) * pageSize;
    return {
      rows: missions.slice(offset, offset + pageSize).map((mission) =>
        this.missionModel.build(mission, { isNewRecord: false })),
      count: missions.length,
    };
  }

  invalidateOwnedMissions(authorId: number) {
    return this.cache.invalidate(ownedMissionsKey(authorId));
  }

  async create(mission: Partial<Mission>, transaction?: Transaction): Promise<Mission> {
    if (mission.categoryId != null) await this.categories.requireExisting(mission.categoryId, transaction);
    const created = await this.missionModel.create(mission, { transaction });
    if (transaction) {
      transaction.afterCommit(() => this.invalidateOwnedMissions(created.authorId));
    } else {
      await this.invalidateOwnedMissions(created.authorId);
    }
    return created;
  }

  async update(id: number, mission: Partial<Mission>, authorId?: number): Promise<Mission | null> {
    if (mission.categoryId != null) await this.categories.requireExisting(mission.categoryId);
    const previousAuthor = mission.authorId === undefined ? undefined : (await this.findOne(id))?.authorId;
    const [, missions] = await this.missionModel.update(mission, {
      where: authorId === undefined ? { id } : { id, authorId },
      returning: true,
    });
    const updated = missions[0];
    if (!updated) return null;
    const authors = new Set([updated.authorId, previousAuthor ?? updated.authorId]);
    await Promise.all([
      this.cache.invalidate(...[...authors].map(ownedMissionsKey)),
      this.conversationCache.invalidateForMission(id),
    ]);
    return updated;
  }

  async updateStatus(id: number, status: MissionStatus, authorId: number): Promise<Mission | null> {
    const [, missions] = await this.missionModel.update({ status }, {
      where: { id, authorId },
      returning: true,
    });
    const updated = missions[0];
    if (!updated) return null;
    await this.invalidateOwnedMissions(updated.authorId);
    return updated;
  }

  async delete(id: number, authorId?: number): Promise<boolean> {
    const owner = authorId ?? (await this.findOne(id))?.authorId;
    if (owner === undefined) return false;
    const deletedRows = await this.missionModel.destroy({
      where: { id, authorId: owner },
    });
    if (!deletedRows) return false;
    await Promise.all([
      this.invalidateOwnedMissions(owner),
      this.conversationCache.invalidateForMission(id),
    ]);
    return true;
  }
}
