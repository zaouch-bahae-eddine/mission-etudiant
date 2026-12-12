import { Injectable, Logger } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { InjectRedis } from '@nestjs-modules/ioredis';
import type { Redis } from 'ioredis';
import { literal, Op, type Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { insertNotification, verificationChannel } from '../../notifications/notification.js';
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
        @InjectConnection() private readonly db: Sequelize,
        @InjectRedis() private readonly redis: Redis,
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
        const status = changes.status;
        if (status === 'VERIFIED' || status === 'REJECTED' || status === 'MANUAL_REVIEW') {
            const save = async (tx: Transaction) => {
                const [, [verification]] = await this.model.update(changes, {
                    where: { id, status: { [Op.ne]: status } },
                    transaction: tx, returning: true,
                });
                if (!verification) return false;

                const userId = Number(verification.userId);
                const notice = await insertNotification(this.db, tx, userId, null, 'ACCOUNT_' + status, { verificationId: id });
                tx.afterCommit(async () => {
                    // Verification runs in a separate process from the authenticated Socket.IO rooms.
                    await this.redis.publish(verificationChannel, JSON.stringify({ userId, notice }))
                        .catch(() => Logger.warn('Verification notification saved but not broadcast', StudentVerificationRepository.name));
                });
                return true;
            };
            return transaction ? save(transaction) : this.db.transaction(save);
        }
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
