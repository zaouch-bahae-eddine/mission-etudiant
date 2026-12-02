import {
    ConflictException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { type Transaction, UniqueConstraintError } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { Mission } from '../missions/mission.model.js';
import {
    MissionApplication,
    MissionApplicationStatus,
} from './mission-application.model.js';

export type ApplicationDecision =
    MissionApplicationStatus.ACCEPTED | MissionApplicationStatus.REJECTED;

@Injectable()
export class MissionApplicationsRepository {
    constructor(
        @InjectModel(MissionApplication)
        private readonly applications: typeof MissionApplication,
        @InjectModel(Mission)
        private readonly missions: typeof Mission,
        @InjectConnection()
        private readonly sequelize: Sequelize,
    ) {}

    async create(
        missionId: number,
        userId: number,
    ): Promise<MissionApplication> {
        try {
            return await this.sequelize.transaction(async (transaction) => {
                await this.findMission(missionId, undefined, transaction);
                return this.applications.create(
                    { missionId, userId },
                    { transaction },
                );
            });
        } catch (error) {
            if (error instanceof UniqueConstraintError) {
                throw new ConflictException('Application already exists');
            }
            throw error;
        }
    }

    findByUser(userId: number): Promise<MissionApplication[]> {
        return this.applications.findAll({
            where: { userId },
            order: [['id', 'DESC']],
        });
    }

    async findByMission(
        missionId: number,
        authorId: number,
    ): Promise<MissionApplication[]> {
        await this.findMission(missionId, authorId);
        return this.applications.findAll({
            where: { missionId },
            order: [['id', 'DESC']],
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
        return this.sequelize.transaction(async (transaction) => {
            await this.findMission(missionId, actor.authorId, transaction);
            const where = {
                id,
                missionId,
                ...(actor.userId === undefined ? {} : { userId: actor.userId }),
            };
            const application = await this.applications.findOne({
                where,
                transaction,
            });
            if (!application) {
                throw new NotFoundException('Application not found');
            }
            if (application.status !== MissionApplicationStatus.PENDING) {
                throw new ConflictException('Application is no longer pending');
            }
            return application.update({ status }, { transaction });
        });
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
