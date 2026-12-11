import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { type SkillDto, type SkillUpdateDto } from './dto/skill.dto.js';
import { CacheService } from '../../cache/cache.service.js';
import { skillCatalogKey } from '../student-cache-keys.js';
import { Skill } from './skill.model.js';

@Injectable()
export class SkillService {
    constructor(
        @InjectModel(Skill) private readonly skillModel: typeof Skill,
        private readonly cache: CacheService,
    ) {}

    findOne(id: number): Promise<Skill | null> {
        return this.skillModel.findByPk(id);
    }

    async create(data: SkillDto): Promise<Skill> {
        const skill = await this.skillModel.create(data);
        await this.cache.invalidate(skillCatalogKey);
        return skill;
    }

    async update(id: number, data: SkillUpdateDto): Promise<Skill | null> {
        const [, skills] = await this.skillModel.update(data, {
            where: { id },
            returning: true,
        });
        if (skills.length) await this.cache.invalidate(skillCatalogKey);
        return skills[0] ?? null;
    }

    async delete(id: number): Promise<boolean> {
        const deletedRows = await this.skillModel.destroy({ where: { id } });
        if (deletedRows) await this.cache.invalidate(skillCatalogKey);
        return deletedRows > 0;
    }
}
