import { insertNotification } from '../notifications/notification.js';
import {
    BadRequestException,
    ConflictException,
    ForbiddenException,
    Injectable,
    Inject,
    NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { literal, Op, QueryTypes, type Transaction, type WhereOptions, UniqueConstraintError } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { MessagingGateway } from '../messaging/messaging.gateway.js';
import { CacheService } from '../cache/cache.service.js';
import { cursorPage, decodeCursor, encodeCursor } from '../pagination/cursor.js';
import { applicationIdSchema, type ApplicationPageQuery, type UserApplicationPageQuery } from './mission-application.dto.js';
import { MissionImageReader } from '../missions/mission-image-reader.js';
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

const cachePrefix = 'mission_applications:page:';
const applicationsTtl = 300;
const pageSize = 12;
const accents = 'àáâäãåçéèêëìíîïñòóôöõùúûüýÿ';
const plainLetters = accents.normalize('NFD').replace(/\p{M}/gu, '');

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
        @Inject(MissionImageReader) private readonly imageReader: MissionImageReader,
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
        @Inject(MessagingGateway) private readonly gateway: MessagingGateway,
    ) {}

    private async notify(
        transaction: Transaction, mission: Mission, application: MissionApplication,
        event: MissionApplicationStatus | 'RECEIVED',
    ) {
        const student = Number(application.userId);
        const toAuthor = event === 'RECEIVED' || event === MissionApplicationStatus.WITHDRAWN;
        const recipient = toAuthor ? mission.authorId : student;
        const actor = toAuthor ? student : mission.authorId;
        if (recipient === actor) return;

        const data = { missionId: mission.id, missionTitle: mission.title, applicationId: application.id, count: 1 };
        const notice = await insertNotification(this.sequelize, transaction, recipient, actor, 'APPLICATION_' + event, data);
        transaction.afterCommit(() => this.gateway.notify(recipient, 'notification:new', notice));
    }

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
                    const created = await this.applications.create(
                        { missionId, userId },
                        { transaction },
                    );
                    await this.notify(transaction, mission, created, 'RECEIVED');
                    return created;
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

    findByUser(userId: number, query: UserApplicationPageQuery = {}) {
        return this.findPage(`${cachePrefix}user:${userId}`, { userId }, query);
    }

    async findMineWithMissionTitle(userId: number, query: UserApplicationPageQuery = {}) {
        const { items, nextCursor } = await this.findByUser(userId, query);
        if (!items.length) return { applications: [], nextCursor };

        const missions = await this.missions.findAll({
            attributes: ['id', 'title', 'description', 'location', 'datetime', 'price', 'authorId', 'deletedAt', 'categoryId'],
            where: { id: items.map(({ missionId }) => missionId) },
            paranoid: false,
        });
        const byId = new Map(missions.map((mission) => [String(mission.id), mission]));
        const visible = missions.filter((mission) => !mission.deletedAt);
        const [identities, images] = await Promise.all([
            this.findIdentities(visible.map(({ authorId }) => authorId)),
            this.imageReader.byMission(visible.map(({ id }) => Number(id))),
        ]);
        const applications = items.map((application) => {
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
                    images: images.get(Number(mission.id)) ?? [],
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
        return { applications, nextCursor };
    }

    async countByMissionIds(missionIds: number[]) {
        if (!missionIds.length) return new Map<number, number>();
        const rows = await this.sequelize.query<{ missionId: string; count: string }>(`
            SELECT mission_id AS "missionId", COUNT(*) AS count
            FROM mission_applications
            WHERE mission_id IN (:missionIds)
            GROUP BY mission_id
        `, { replacements: { missionIds }, type: QueryTypes.SELECT });
        return new Map(rows.map(({ missionId, count }) => [Number(missionId), Number(count)]));
    }

    async findStatusesByMissionIds(userId: number, missionIds: number[]) {
        if (!missionIds.length) return new Map<string, MissionApplicationStatus>();

        const rows = await this.applications.findAll({
            attributes: ['missionId', 'status'],
            where: { userId, missionId: missionIds },
        });
        return new Map(rows.map(({ missionId, status }) => [String(missionId), status]));
    }


    async findCandidates(missionId: number, authorId: number, query: ApplicationPageQuery = {}) {
        const { items, nextCursor } = await this.findByMission(missionId, authorId, query);
        const identities = await this.findIdentities(items.map(({ userId }) => userId));
        const applications = items.map((application) => {
            const candidate = identities.get(String(application.userId));
            return {
                ...application,
                candidateName: candidate?.name ?? null,
                candidateAvatarUrl: candidate?.avatarUrl ?? null,
                hasPublicProfile: candidate?.hasPublicProfile ?? false,
            };
        });
        return { applications, nextCursor };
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

    async findByMission(missionId: number, authorId: number, query: ApplicationPageQuery = {}) {
        await this.findMission(missionId, authorId);
        return this.findPage(`${cachePrefix}mission:${missionId}`, { missionId }, query);
    }

    private findPage(
        key: string, owner: WhereOptions, { cursor, status, q, missionIds }: UserApplicationPageQuery,
    ) {
        const search = q?.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
        const scope = JSON.stringify([key, status ?? null, search || null, missionIds ?? null]);
        const beforeId = decodeCursor(cursor, scope, applicationIdSchema, () => new BadRequestException('Curseur invalide'));
        const load = async () => {
            const conditions: WhereOptions[] = [owner];
            if (beforeId) conditions.push({ id: { [Op.lt]: beforeId } });
            if (status) conditions.push({ status });
            if (missionIds) conditions.push({ missionId: { [Op.in]: missionIds } });
            if (search) {
                conditions.push(literal(`
                    EXISTS (
                        SELECT 1 FROM missions m WHERE m.id = "MissionApplication"."mission_id"
                        AND strpos(translate(lower(m.title), '${accents}', '${plainLetters}'), ${this.sequelize.escape(search)}) > 0
                    )
                `));
            }
            const rows = await this.applications.findAll({
                where: { [Op.and]: conditions },
                order: [['id', 'DESC']],
                limit: pageSize + 1,
            });
            return cursorPage(rows.map(toListItem), pageSize, ({ id }) => encodeCursor(scope, id));
        };
        if (beforeId || status || search || missionIds) return load();
        return this.cache.getOrSet(key, load, applicationsTtl, { module: 'mission-applications' });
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
                const mission = await this.findMission(missionId, actor.authorId, transaction);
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
                if (mission.status === 'COMPLETED'
                    && (status === MissionApplicationStatus.ACCEPTED || status === MissionApplicationStatus.REJECTED)) {
                    throw new ConflictException('Cette mission est terminée.');
                }
                const canChange = status === MissionApplicationStatus.PENDING
                    ? application.status === MissionApplicationStatus.ACCEPTED
                      || application.status === MissionApplicationStatus.REJECTED
                    : application.status === MissionApplicationStatus.PENDING;
                if (!canChange) {
                    throw new ConflictException('Application status cannot be changed');
                }
                await application.update({ status }, { transaction });
                await this.notify(transaction, mission, application, status);
                return application;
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
