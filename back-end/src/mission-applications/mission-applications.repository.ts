import {
    ConflictException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { type Transaction, UniqueConstraintError } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { CacheService } from '../cache/cache.service.js';
import { Mission } from '../missions/mission.model.js';
import {
    MissionApplication,
    MissionApplicationStatus,
} from './mission-application.model.js';

export type ApplicationDecision =
    MissionApplicationStatus.ACCEPTED | MissionApplicationStatus.REJECTED;

type ApplicationListItem = Pick<
    MissionApplication,
    'id' | 'missionId' | 'userId' | 'status'
> & { createdAt: string; updatedAt: string };

const cachePrefix = 'mission_applications:';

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
                    await this.findMission(missionId, undefined, transaction);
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
        });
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
        });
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
                if (application.status !== MissionApplicationStatus.PENDING) {
                    throw new ConflictException(
                        'Application is no longer pending',
                    );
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
    ): Promise<void> {
        // Lock the mission for writes so they cannot race with a soft delete.
        const mission = await this.missions.findOne({
            where: { id, ...(authorId === undefined ? {} : { authorId }) },
            transaction,
            lock: transaction?.LOCK.UPDATE,
        });
        if (!mission) {
            throw new NotFoundException('Mission not found');
        }
    }
}
