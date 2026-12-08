import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { literal, type Transaction } from 'sequelize';
import {
    type CreateStudentVerificationDto,
    type DeleteStudentVerificationDto,
    type UpdateStudentVerificationDto,
} from './dto/student-verification.dto.js';
import {
    StudentVerification,
    type VerificationStatus,
} from './student-verification.model.js';

@Injectable()
export class StudentVerificationRepository {
    constructor(
        @InjectModel(StudentVerification)
        private readonly model: typeof StudentVerification,
    ) {}

    findById(id: number): Promise<StudentVerification | null> {
        return this.model.findByPk(id);
    }

    async findLatestStatusByUserId(
        userId: number,
    ): Promise<VerificationStatus | null> {
        const verification = await this.model.findOne({
            attributes: ['status'],
            where: { userId },
            order: [['id', 'DESC']],
        });
        return verification?.status ?? null;
    }

    async claim(id: number): Promise<StudentVerification | null> {
        const [, [verification]] = await this.model.update(
            { status: 'PROCESSING', attempts: literal('attempts + 1') },
            { where: { id, status: 'PENDING' }, returning: true },
        );
        return verification ?? null;
    }

    async releaseClaim(id: number, attempts: number): Promise<void> {
        await this.model.update(
            { status: 'PENDING' },
            { where: { id, status: 'PROCESSING', attempts } },
        );
    }

    create(
        data: CreateStudentVerificationDto,
        transaction?: Transaction,
    ): Promise<StudentVerification> {
        return this.model.create(data, { transaction });
    }

    async update(
        { id, ...changes }: UpdateStudentVerificationDto,
        transaction?: Transaction,
    ): Promise<boolean> {
        const [updatedRows] = await this.model.update(changes, {
            where: { id },
            transaction,
        });
        return updatedRows > 0;
    }

    async delete(
        { id }: DeleteStudentVerificationDto,
        transaction?: Transaction,
    ): Promise<boolean> {
        const deletedRows = await this.model.destroy({
            where: { id },
            transaction,
        });
        return deletedRows > 0;
    }
}
