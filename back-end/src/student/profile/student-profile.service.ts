import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { StudentProfile } from './student-profile.model.js';
import {
    type StudentProfileDto,
    type StudentProfileUpdateDto,
} from './dto/student-profile.dto.js';
import { type Transaction } from 'sequelize';
import { ConversationCacheService } from '../../messaging/conversation-cache.service.js';

@Injectable()
export class StudentProfileService {
    constructor(
        @InjectModel(StudentProfile)
        private readonly studentProfileModel: typeof StudentProfile,
        private readonly conversationCache: ConversationCacheService,
    ) {}

    findByUserId(userId: number): Promise<StudentProfile | null> {
        return this.studentProfileModel.findOne({
            where: {
                userId,
            },
        });
    }

    async create(data: StudentProfileDto, transaction?: Transaction): Promise<StudentProfile> {
        const profile = await this.studentProfileModel.create(data, { transaction });
        if (transaction) {
            transaction.afterCommit(() => this.conversationCache.invalidateForUser(data.userId));
        } else {
            await this.conversationCache.invalidateForUser(data.userId);
        }
        return profile;
    }

    async saveStudentProfile(
        userId: number,
        data: StudentProfileUpdateDto,
    ): Promise<StudentProfile> {
        const [profile] = await this.studentProfileModel.upsert(
            { ...data, userId },
            { returning: true },
        );
        await this.conversationCache.invalidateForUser(userId);
        return profile;
    }

    async updateStudentProfile(
        userId: number,
        updateData: StudentProfileUpdateDto,
    ): Promise<StudentProfile> {
        const [, res] = await this.studentProfileModel.update(updateData, {
            where: { userId },
            returning: true,
        });
        return res[0];
    }

    async deleteStudentProfile(userId: number): Promise<number> {
        const deleted = await this.studentProfileModel.destroy({
            where: { userId },
        });
        if (deleted) await this.conversationCache.invalidateForUser(userId);
        return deleted;
    }
}
