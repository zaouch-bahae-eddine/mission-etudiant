import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { type Transaction } from 'sequelize';
import { MissionCategory } from './mission-category.model.js';

@Injectable()
export class MissionCategoriesRepository {
    constructor(@InjectModel(MissionCategory) private readonly categories: typeof MissionCategory) {}

    findAll() {
        return this.categories.findAll({ attributes: ['id', 'name'], order: [['name', 'ASC'], ['id', 'ASC']] });
    }

    async requireExisting(id: number, transaction?: Transaction) {
        const category = await this.categories.findByPk(id, { attributes: ['id'], transaction });
        if (!category) throw new BadRequestException('Catégorie de mission inconnue.');
    }
}
