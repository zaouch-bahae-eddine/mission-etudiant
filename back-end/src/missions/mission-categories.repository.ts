import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { type Transaction } from 'sequelize';
import { CacheService } from '../cache/cache.service.js';
import { MissionCategory } from './mission-category.model.js';

export const missionCategoriesListKey = 'missions:categories:list';

@Injectable()
export class MissionCategoriesRepository {
    constructor(
        @InjectModel(MissionCategory) private readonly categories: typeof MissionCategory,
        private readonly cache: CacheService,
    ) {}

    findAll() {
        return this.cache.getOrSet(missionCategoriesListKey, async () => {
            const rows = await this.categories.findAll({
                attributes: ['id', 'name'],
                order: [['name', 'ASC'], ['id', 'ASC']],
            });
            return rows.map(({ id, name }) => ({ id, name }));
        }, 600, { module: 'missions' });
    }

    async requireExisting(id: number, transaction?: Transaction) {
        const category = await this.categories.findByPk(id, { attributes: ['id'], transaction });
        if (!category) throw new BadRequestException('Catégorie de mission inconnue.');
    }
}
