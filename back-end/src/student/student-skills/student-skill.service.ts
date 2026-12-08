import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { type StudentSkillDto } from './dto/student-skill.dto.js';
import { StudentSkill } from './student-skill.model.js';
import { type Transaction } from 'sequelize';
import { StudentProfile } from '../profile/student-profile.model.js';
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
    ) {}

    async listSkills(studentId: number): Promise<Skill[]> {
        const links = await this.findByStudent(studentId);
        if (!links.length) return [];
        return this.skillModel.findAll({
            where: { id: links.map(({ skillId }) => skillId) },
            order: [['name', 'ASC'], ['id', 'ASC']],
        });
    }

    listCatalog(): Promise<Skill[]> {
        return this.skillModel.findAll({ order: [['name', 'ASC'], ['id', 'ASC']] });
    }

    async selectSkill(studentId: number, skillId: number, transaction: Transaction): Promise<void> {
        await this.requireProfile(studentId, transaction);
        const skill = await this.skillModel.findByPk(skillId, { transaction });
        if (!skill) throw new NotFoundException();

        await this.studentSkillModel.findOrCreate({
            where: { studentId, skillId },
            defaults: { studentId, skillId },
            transaction,
        });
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

    create(data: StudentSkillDto): Promise<StudentSkill> {
        return this.studentSkillModel.create(data);
    }

    bulkCreate(
        data: StudentSkillDto[],
        transaction?: Transaction,
    ): Promise<StudentSkill[]> {
        return this.studentSkillModel.bulkCreate(data, { transaction });
    }
    async delete(studentId: number, skillId: number): Promise<boolean> {
        const deletedRows = await this.studentSkillModel.destroy({
            where: { studentId, skillId },
        });
        return deletedRows > 0;
    }
}
