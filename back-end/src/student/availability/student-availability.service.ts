import { Injectable } from '@nestjs/common';
import { CacheService } from '../../cache/cache.service.js';
import { studentAvailabilityKey, studentDirectoryKey } from '../student-cache-keys.js';
import { StudentProfile } from '../profile/student-profile.model.js';
import { InjectModel } from '@nestjs/sequelize';
import { StudentAvailability } from './student-availability.model.js';
import {
    type StudentAvailabilityCreateDto,
    type StudentAvailabilityRegistrationDto,
    type StudentAvailabilityUpdateDto,
} from './dto/student-availability.dto.js';
import { type Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';


export type UpdateStudentAvailability = StudentAvailabilityUpdateDto;

function timeToSeconds(time: string): number {
    const [hours, minutes, seconds = 0] = time.split(':').map(Number);
    return hours * 3600 + minutes * 60 + seconds;
}

@Injectable()
export class StudentAvailabilityService {
    constructor(
        @InjectModel(StudentAvailability)
        private readonly studentAvailabilityModel: typeof StudentAvailability,
        @InjectModel(StudentProfile)
        private readonly profileModel: typeof StudentProfile,
        private readonly sequelize: Sequelize,
        private readonly cache: CacheService,
    ) {}

    async listForStudent(studentId: number): Promise<StudentAvailability[]> {
        const slots = await this.cache.getOrSet(studentAvailabilityKey(studentId), async () => {
            const rows = await this.studentAvailabilityModel.findAll({
                where: { studentId },
                order: [['dayOfWeek', 'ASC'], ['startTime', 'ASC']],
            });
            return rows.map((row) => row.get({ plain: true }));
        }, 120, { module: 'students' });
        return slots.map((slot) => this.studentAvailabilityModel.build(slot, { isNewRecord: false }));
    }

    async createCalendarSlot(studentId: number, data: StudentAvailabilityRegistrationDto): Promise<StudentAvailability> {
        return this.sequelize.transaction(async (transaction) => {
            const [, profileCreated] = await this.profileModel.findOrCreate({
                where: { userId: studentId },
                defaults: { userId: studentId },
                transaction,
            });
            await this.profileModel.findByPk(studentId, {
                lock: transaction.LOCK.UPDATE,
                transaction,
            });
            const [slot, created] = await this.studentAvailabilityModel.findOrCreate({
                where: { studentId, ...data },
                defaults: { studentId, ...data },
                transaction,
            });
            const keys: string[] = [];
            if (created) keys.push(studentAvailabilityKey(studentId));
            if (profileCreated) keys.push(studentDirectoryKey);
            if (keys.length) transaction.afterCommit(() => this.cache.invalidate(...keys));
            return slot;
        });
    }

    async updateCalendarSlot(
        studentId: number,
        id: number,
        data: StudentAvailabilityRegistrationDto,
    ): Promise<StudentAvailability | null> {
        const [, slots] = await this.studentAvailabilityModel.update(data, {
            where: { id, studentId },
            returning: true,
        });
        if (slots.length) await this.cache.invalidate(studentAvailabilityKey(studentId));
        return slots[0] ?? null;
    }

    async deleteCalendarSlot(studentId: number, id: number): Promise<boolean> {
        const deleted = await this.studentAvailabilityModel.destroy({ where: { id, studentId } });
        if (deleted) await this.cache.invalidate(studentAvailabilityKey(studentId));
        return deleted > 0;
    }


    findOne(id: number): Promise<StudentAvailability | null> {
        return this.studentAvailabilityModel.findByPk(id);
    }

    async create(data: StudentAvailabilityCreateDto, transaction?: Transaction): Promise<StudentAvailability> {
        const slot = await this.studentAvailabilityModel.create(data, { transaction });
        await this.invalidateSlots([slot], transaction);
        return slot;
    }

    async bulkCreate(data: StudentAvailabilityCreateDto[], transaction?: Transaction): Promise<StudentAvailability[]> {
        const slots = await this.studentAvailabilityModel.bulkCreate(data, { transaction });
        await this.invalidateSlots(slots, transaction);
        return slots;
    }

    private async invalidateSlots(slots: StudentAvailability[], transaction?: Transaction) {
        const keys = [...new Set(slots.map(({ studentId }) => studentAvailabilityKey(studentId)))];
        if (transaction) transaction.afterCommit(() => this.cache.invalidate(...keys));
        else await this.cache.invalidate(...keys);
    }

    async updateForStudent(
        studentId: number,
        data: StudentAvailabilityRegistrationDto,
    ): Promise<StudentAvailability> {
        return this.sequelize.transaction(async (transaction) => {
            const existing = await this.studentAvailabilityModel.findAll({
                where: { studentId, dayOfWeek: data.dayOfWeek },
                order: [['startTime', 'ASC']],
                transaction,
                lock: transaction.LOCK.UPDATE,
            });

            let startTime = data.startTime;
            let endTime = data.endTime;
            let startSeconds = timeToSeconds(startTime);
            let endSeconds = timeToSeconds(endTime);
            const overlapping: StudentAvailability[] = [];

            let foundOverlap = true;
            while (foundOverlap) {
                foundOverlap = false;
                for (const availability of existing) {
                    if (overlapping.includes(availability)) continue;

                    const availabilityStart = timeToSeconds(availability.startTime);
                    const availabilityEnd = timeToSeconds(availability.endTime);

                    if (availabilityStart < endSeconds && availabilityEnd > startSeconds) {
                        overlapping.push(availability);
                        foundOverlap = true;
                        if (availabilityStart < startSeconds) {
                            startTime = availability.startTime;
                            startSeconds = availabilityStart;
                        }
                        if (availabilityEnd > endSeconds) {
                            endTime = availability.endTime;
                            endSeconds = availabilityEnd;
                        }
                    }
                }
            }

            transaction.afterCommit(() => this.cache.invalidate(studentAvailabilityKey(studentId)));
            if (overlapping.length === 0) {
                return this.studentAvailabilityModel.create(
                    { ...data, studentId },
                    { transaction },
                );
            }

            const [primary, ...merged] = overlapping.sort(
                (left, right) =>
                    timeToSeconds(left.startTime) -
                    timeToSeconds(right.startTime),
            );
            const [, updated] = await this.studentAvailabilityModel.update(
                { startTime, endTime },
                {
                    where: { id: primary.id },
                    returning: true,
                    transaction,
                },
            );
            if (merged.length > 0) {
                await this.studentAvailabilityModel.destroy({
                    where: { id: merged.map(({ id }) => id) },
                    transaction,
                });
            }

            return updated[0];
        });
    }

    async update(
        id: number,
        data: UpdateStudentAvailability,
    ): Promise<StudentAvailability | null> {
        const [, availabilities] = await this.studentAvailabilityModel.update(
            data,
            {
                where: { id },
                returning: true,
            },
        );
        await this.invalidateSlots(availabilities);
        return availabilities[0] ?? null;
    }

    async delete(id: number): Promise<boolean> {
        return this.sequelize.transaction(async (transaction) => {
            const slot = await this.studentAvailabilityModel.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
            if (!slot) return false;
            await slot.destroy({ transaction });
            await this.invalidateSlots([slot], transaction);
            return true;
        });
    }
}
