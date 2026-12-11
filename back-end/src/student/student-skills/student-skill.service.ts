import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { type StudentSkillDto } from './dto/student-skill.dto.js';
import { StudentSkill } from './student-skill.model.js';
import { type Transaction } from 'sequelize';
import { StudentProfile } from '../profile/student-profile.model.js';
import { CacheService } from '../../cache/cache.service.js';
import { skillCatalogKey, studentSkillsKey } from '../student-cache-keys.js';
import { Skill } from '../skills/skill.model.js';

@Injectable()
export class StudentSkillService {
    constructor(
        @InjectModel(StudentSkill)
        private readonly studentSkillModel: typeof StudentSkill,
        @InjectModel(StudentProfile)
        private readonly profileModel: typeof StudentProfile,
        @InjectModel(Skill)
        private readonly skillModel: typeof Skill,
        private readonly cache: CacheService,
    ) {}

    async listSkills(studentId: number): Promise<Skill[]> {
        const selected = await this.cache.getOrSet(studentSkillsKey(studentId), async () => {
            const links = await this.findByStudent(studentId);
            return links.map(({ skillId }) => skillId);
        }, 120, { module: 'students' });
        if (!selected.length) return [];
        const ids = new Set(selected);
        const catalog = await this.loadCatalog();
        return this.skillModel.bulkBuild(catalog.filter(({ id }) => ids.has(id)), { isNewRecord: false });
    }

    async listCatalog(): Promise<Skill[]> {
        return this.skillModel.bulkBuild(await this.loadCatalog(), { isNewRecord: false });
    }

    private loadCatalog() {
        return this.cache.getOrSet(skillCatalogKey, () => this.skillModel.findAll({
            attributes: ['id', 'name'],
            order: [['name', 'ASC'], ['id', 'ASC']],
            raw: true,
        }), 600, { module: 'students' });
    }

    async selectSkill(studentId: number, skillId: number, transaction: Transaction): Promise<void> {
        await this.requireProfile(studentId, transaction);
        const skill = await this.skillModel.findByPk(skillId, { transaction });
        if (!skill) throw new NotFoundException();

        const [, created] = await this.studentSkillModel.findOrCreate({
            where: { studentId, skillId },
            defaults: { studentId, skillId },
            transaction,
        });
        if (created) transaction.afterCommit(() => this.cache.invalidate(studentSkillsKey(studentId)));
    }

    private async requireProfile(studentId: number, transaction: Transaction) {
        const profile = await this.profileModel.findByPk(studentId, {
            lock: transaction.LOCK.UPDATE,
            transaction,
        });
        if (!profile) throw new NotFoundException('Enregistre ton profil étudiant d’abord');
    }

    findOne(studentId: number, skillId: number): Promise<StudentSkill | null> {
        return this.studentSkillModel.findOne({
            where: { studentId, skillId },
        });
    }

    findByStudent(studentId: number): Promise<StudentSkill[]> {
        return this.studentSkillModel.findAll({ where: { studentId } });
    }

    async create(data: StudentSkillDto): Promise<StudentSkill> {
        const link = await this.studentSkillModel.create(data);
        await this.cache.invalidate(studentSkillsKey(link.studentId));
        return link;
    }

    async bulkCreate(
        data: StudentSkillDto[],
        transaction?: Transaction,
    ): Promise<StudentSkill[]> {
        const links = await this.studentSkillModel.bulkCreate(data, { transaction });
        const keys = [...new Set(links.map(({ studentId }) => studentSkillsKey(studentId)))];
        if (transaction) transaction.afterCommit(() => this.cache.invalidate(...keys));
        else await this.cache.invalidate(...keys);
        return links;
    }
    async delete(studentId: number, skillId: number): Promise<boolean> {
        const deletedRows = await this.studentSkillModel.destroy({
            where: { studentId, skillId },
        });
        if (deletedRows) await this.cache.invalidate(studentSkillsKey(studentId));
        return deletedRows > 0;
    }
}
