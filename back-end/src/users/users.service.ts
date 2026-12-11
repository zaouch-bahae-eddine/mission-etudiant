import {
    BadRequestException,
    Injectable,
    Logger,
    NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { Sequelize } from 'sequelize-typescript';
import { User } from './user.model.js';
import { PaginationFilterDto } from '../pagination/pagination.js';
import { type Transaction } from 'sequelize';
import { type UserDto } from './dto/user.dto.js';
import { FileManagerService } from '../file/file-manager.service.js';
import { s3ManagerService } from '../s3/s3-manager.service.js';
import { CacheService } from '../cache/cache.service.js';
import { studentAvailabilityKey, studentDirectoryKey, studentSkillsKey } from '../student/student-cache-keys.js';
import { ConversationCacheService } from '../messaging/conversation-cache.service.js';

const avatarBucket = 'AWS_AVATAR_BUCKET';
const avatarUrlExpiration = 24 * 60 * 60;
const managedAvatarKey =
    /^avatars\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:jpe?g|png)$/;

@Injectable()
export class UsersService {
    private readonly logger = new Logger(UsersService.name);

    constructor(
        @InjectModel(User) private readonly userModel: typeof User,
        @InjectConnection() private readonly sequelize: Sequelize,
        private readonly storage: s3ManagerService,
        private readonly files: FileManagerService,
        private readonly conversationCache: ConversationCacheService,
        private readonly cache: CacheService,
    ) {}

    async findAll(paginationfilter: PaginationFilterDto): Promise<User[]> {
        return this.userModel.findAll({
            limit: paginationfilter.limit,
            offset: (paginationfilter.page - 1) * paginationfilter.limit,
            order: paginationfilter.sortBy
                ? [
                      [
                          paginationfilter.sortBy,
                          paginationfilter.sortOrder || 'ASC',
                      ],
                  ]
                : undefined,
        });
    }

    async findOne(id: number): Promise<User | null> {
        return this.userModel.findByPk(id);
    }

    async findByEmail(email: string): Promise<User | null> {
        return this.userModel.findOne({
            where: { email },
        });
    }

    async findByUserProviderId(userProviderId: string): Promise<User | null> {
        return this.userModel.findOne({
            where: { userProviderId },
        });
    }

    async create(user: UserDto & { avatarKey?: string }): Promise<User> {
        return this.userModel.create({
            ...user,
            passwordHash: await this.hashPassword(user.password),
        });
    }

    async update(userId: number, user: Partial<User>): Promise<User | null> {
        const [affectedRows] = await this.userModel.update(user, {
            where: { id: userId },
        });
        if (affectedRows === 0) {
            return null;
        }
        const identityChanged = user.firstName !== undefined || user.lastName !== undefined || user.avatarKey !== undefined;
        await Promise.all([
            identityChanged ? this.conversationCache.invalidateForUser(userId) : undefined,
            identityChanged || user.city !== undefined ? this.cache.invalidate(studentDirectoryKey) : undefined,
        ]);
        return this.findOne(userId);
    }

    async delete(id: number): Promise<boolean> {
        const deleted = await this.sequelize.transaction(
            async (transaction) => {
                const user = await this.findForUpdate(id, transaction);
                if (!user) return null;
                await user.destroy({ transaction });
                return user;
            },
        );
        if (deleted) {
            await Promise.all([
                this.cache.invalidate(studentDirectoryKey, studentAvailabilityKey(id), studentSkillsKey(id)),
                this.cleanAvatar(deleted.avatarKey),
            ]);
        }
        return deleted !== null;
    }

    async uploadAvatar(id: number, file: Express.Multer.File | undefined) {
        if (!file || !['image/jpeg', 'image/png'].includes(file.mimetype)) {
            throw new BadRequestException('Une photo JPEG ou PNG est requise');
        }
        await this.files.verifyFileFormat(file);
        const avatarKey = await this.storage.uploadFile(file, avatarBucket);
        let avatarUrl: string;
        let previousKey: string | null;
        try {
            avatarUrl = await this.storage.signDownloadUrl(
                avatarKey,
                avatarBucket,
                avatarUrlExpiration,
            );
            previousKey = await this.setAvatarKey(id, avatarKey);
        } catch (error) {
            await this.cleanAvatar(avatarKey);
            throw error;
        }
        await this.cleanAvatar(previousKey);
        return { avatarUrl };
    }

    async getAvatarUrl(key: string | null): Promise<string | null> {
        if (!key || !managedAvatarKey.test(key)) return null;
        return this.storage.signDownloadUrl(
            key,
            avatarBucket,
            avatarUrlExpiration,
        );
    }

    async deleteAvatar(id: number): Promise<void> {
        await this.cleanAvatar(await this.setAvatarKey(id, null));
    }

    private async setAvatarKey(
        id: number,
        key: string | null,
    ): Promise<string | null> {
        const previousKey = await this.sequelize.transaction(async (transaction) => {
            const user = await this.findForUpdate(id, transaction);
            if (!user) throw new NotFoundException('Utilisateur introuvable');
            const previousKey = user.avatarKey;
            await user.update({ avatarKey: key }, { transaction });
            return previousKey;
        });
        await Promise.all([
            this.conversationCache.invalidateForUser(id),
            this.cache.invalidate(studentDirectoryKey),
        ]);
        return previousKey;
    }

    private findForUpdate(id: number, transaction: Transaction) {
        return this.userModel.findByPk(id, {
            transaction,
            lock: transaction.LOCK.UPDATE,
        });
    }

    private async cleanAvatar(key: string | null): Promise<void> {
        if (!key || !managedAvatarKey.test(key)) return;
        try {
            await this.storage.deleteFile(key, avatarBucket);
        } catch {
            this.logger.error(`Impossible de supprimer la photo ${key}`);
        }
    }

    async hashPassword(password: string): Promise<string> {
        const bcrypt = await import('bcryptjs');
        const saltRounds = 10;
        return bcrypt.hash(password, saltRounds);
    }
}
