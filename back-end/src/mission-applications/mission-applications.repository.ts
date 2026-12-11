import {
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { type Transaction, UniqueConstraintError } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { CacheService } from '../cache/cache.service.js';
import { Mission } from '../missions/mission.model.js';
import { StudentProfile } from '../student/profile/student-profile.model.js';
import { User } from '../users/user.model.js';
import { UsersService } from '../users/users.service.js';
import {
    MissionApplication,
    MissionApplicationStatus,
} from './mission-application.model.js';

export type ApplicationDecision =
    MissionApplicationStatus.PENDING
    | MissionApplicationStatus.ACCEPTED
    | MissionApplicationStatus.REJECTED;

type ApplicationListItem = Pick<
    MissionApplication,
    'id' | 'missionId' | 'userId' | 'status'
> & { createdAt: string; updatedAt: string };

const cachePrefix = 'mission_applications:';
const userApplicationsTtl = 24 * 60 * 60;
const missionApplicationsTtl = 300;

function toListItem({
    id,
    missionId,
    userId,
    status,
    createdAt,
    updatedAt,
}: MissionApplication): ApplicationListItem {
    return {
        id,
        missionId,
        userId,
        status,
        createdAt: createdAt.toISOString(),
        updatedAt: updatedAt.toISOString(),
    };
}

@Injectable()
export class MissionApplicationsRepository {
    constructor(
        @InjectModel(MissionApplication)
        private readonly applications: typeof MissionApplication,
        @InjectModel(Mission)
        private readonly missions: typeof Mission,
        @InjectModel(User)
        private readonly users: typeof User,
        private readonly usersService: UsersService,
        @InjectModel(StudentProfile)
        private readonly profiles: typeof StudentProfile,
        @InjectConnection()
        private readonly sequelize: Sequelize,
        private readonly cache: CacheService,
    ) {}
    async create(
        missionId: number,
        userId: number,
    ): Promise<MissionApplication> {
        try {
            const application = await this.sequelize.transaction(
                async (transaction) => {
                    const mission = await this.findMission(missionId, undefined, transaction);
                    if (mission.authorId === userId) {
                        throw new ForbiddenException('Cannot apply to your own mission');
                    }
                    return this.applications.create(
                        { missionId, userId },
                        { transaction },
                    );
                },
            );
            await this.cache.invalidate(
                `${cachePrefix}user:${userId}`,
                `${cachePrefix}mission:${missionId}`,
            );
            return application;
        } catch (error) {
            if (error instanceof UniqueConstraintError) {
                throw new ConflictException('Application already exists');
            }
            throw error;
        }
    }

    async findByUser(userId: number): Promise<ApplicationListItem[]> {
        const key = `${cachePrefix}user:${userId}`;
        return this.cache.getOrSet(key, async () => {
            const rows = await this.applications.findAll({
                where: { userId },
                order: [['id', 'DESC']],
            });
            return rows.map(toListItem);
        }, userApplicationsTtl, { protectInvalidation: true });
    }

    async findMineWithMissionTitle(userId: number) {
        const applications = await this.findByUser(userId);
        if (!applications.length) return [];

        const missions = await this.missions.findAll({
            attributes: ['id', 'title', 'description', 'location', 'datetime', 'price', 'authorId', 'deletedAt', 'categoryId'],
            where: { id: applications.map(({ missionId }) => missionId) },
            paranoid: false,
        });
        const byId = new Map(missions.map((mission) => [String(mission.id), mission]));
        const identities = await this.findIdentities(missions.filter((mission) => !mission.deletedAt).map(({ authorId }) => authorId));
        return applications.map((application) => {
            const mission = byId.get(String(application.missionId));
            const author = mission && identities.get(String(mission.authorId));
            return {
                ...application,
                missionTitle: mission?.title ?? null,
                missionCategoryId: mission?.categoryId ?? null,
                mission: mission && !mission.deletedAt ? {
                    id: Number(mission.id),
                    title: mission.title,
                    description: mission.description,
                    location: mission.location,
                    datetime: mission.datetime,
                    price: mission.price,
                    authorId: mission.authorId,
                    categoryId: mission.categoryId,
                    authorName: author?.name ?? null,
                    authorAvatarUrl: author?.avatarUrl ?? null,
                    authorHasPublicProfile: author?.hasPublicProfile ?? false,
                } : null,
            };
        });
    }

    async findStatusesByMissionIds(userId: number, missionIds: number[]) {
        if (!missionIds.length) return new Map<string, MissionApplicationStatus>();

        const rows = await this.applications.findAll({
            attributes: ['missionId', 'status'],
            where: { userId, missionId: missionIds },
        });
        return new Map(rows.map(({ missionId, status }) => [String(missionId), status]));
    }


    async findCandidates(missionId: number, authorId: number) {
        const applications = await this.findByMission(missionId, authorId);
        if (!applications.length) return [];

        const identities = await this.findIdentities(applications.map(({ userId }) => userId));
        return applications.map((application) => {
            const candidate = identities.get(String(application.userId));
            return {
                ...application,
                candidateName: candidate?.name ?? null,
                candidateAvatarUrl: candidate?.avatarUrl ?? null,
                hasPublicProfile: candidate?.hasPublicProfile ?? false,
            };
        });
    }

    private async findIdentities(ids: (number | string)[]) {
        const userIds = [...new Set(ids)];
        if (!userIds.length) return new Map<string, { name: string | null; avatarUrl: string | null; hasPublicProfile: boolean }>();
        const [users, profiles] = await Promise.all([
            this.users.findAll({
                attributes: ['id', 'firstName', 'lastName', 'avatarKey'],
                where: { id: userIds },
            }),
            this.profiles.findAll({
                attributes: ['userId'],
                where: { userId: userIds },
            }),
        ]);
        const publicProfiles = new Set(profiles.map(({ userId }) => String(userId)));
        return new Map(await Promise.all(users.map(async (user) => {
            const avatarUrl = await this.usersService.getAvatarUrl(user.avatarKey).catch(() => null);
            const name = [user.firstName, user.lastName].filter(Boolean).join(' ');
            return [String(user.id), { name: name || null, avatarUrl, hasPublicProfile: publicProfiles.has(String(user.id)) }] as const;
        })));
    }

    async findByMission(
        missionId: number,
        authorId: number,
    ): Promise<ApplicationListItem[]> {
        await this.findMission(missionId, authorId);
        const key = `${cachePrefix}mission:${missionId}`;
        return this.cache.getOrSet(key, async () => {
            const rows = await this.applications.findAll({
                where: { missionId },
                order: [['id', 'DESC']],
            });
            return rows.map(toListItem);
        }, missionApplicationsTtl, { protectInvalidation: true });
    }

    decide(
        missionId: number,
        id: string,
        authorId: number,
        status: ApplicationDecision,
    ) {
        return this.changeStatus(missionId, id, status, { authorId });
    }

    withdraw(missionId: number, id: string, userId: number) {
        return this.changeStatus(
            missionId,
            id,
            MissionApplicationStatus.WITHDRAWN,
            { userId },
        );
    }

    private async changeStatus(
        missionId: number,
        id: string,
        status: MissionApplicationStatus,
        actor:
            | { authorId: number; userId?: never }
            | { userId: number; authorId?: never },
    ): Promise<MissionApplication> {
        const updated = await this.sequelize.transaction(
            async (transaction) => {
                await this.findMission(missionId, actor.authorId, transaction);
                const where = {
                    id,
                    missionId,
                    ...(actor.userId === undefined
                        ? {}
                        : { userId: actor.userId }),
                };
                const application = await this.applications.findOne({
                    where,
                    transaction,
                });
                if (!application) {
                    throw new NotFoundException('Application not found');
                }
                const canChange = status === MissionApplicationStatus.PENDING
                    ? application.status === MissionApplicationStatus.ACCEPTED
                      || application.status === MissionApplicationStatus.REJECTED
                    : application.status === MissionApplicationStatus.PENDING;
                if (!canChange) {
                    throw new ConflictException('Application status cannot be changed');
                }
                return application.update({ status }, { transaction });
            },
        );
        await this.cache.invalidate(
            `${cachePrefix}user:${updated.userId}`,
            `${cachePrefix}mission:${missionId}`,
        );
        return updated;
    }

    private async findMission(
        id: number,
        authorId?: number,
        transaction?: Transaction,
    ): Promise<Mission> {
        // Lock the mission for writes so they cannot race with a soft delete.
        const mission = await this.missions.findOne({
            where: { id, ...(authorId === undefined ? {} : { authorId }) },
            transaction,
            lock: transaction?.LOCK.UPDATE,
        });
        if (!mission) {
            throw new NotFoundException('Mission not found');
        }
        return mission;
    }
}
