import {
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { Op, QueryTypes, UniqueConstraintError } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { CacheService } from '../cache/cache.service.js';
import { MissionApplication, MissionApplicationStatus } from '../mission-applications/mission-application.model.js';
import { Mission } from '../missions/mission.model.js';
import { StudentProfile } from '../student/profile/student-profile.model.js';
import { User } from '../users/user.model.js';
import { UsersService } from '../users/users.service.js';
import { type ReviewCreationDto } from './review.dto.js';
import { Review, ReviewStatus } from './review.model.js';

const publicationDelayMs = 3 * 24 * 60 * 60 * 1000;
const publicReviewsKey = (userId: number) => `reviews:public:${userId}`;

@Injectable()
export class ReviewsRepository {
    constructor(
        @InjectModel(Review) private readonly reviews: typeof Review,
        @InjectModel(Mission) private readonly missions: typeof Mission,
        @InjectModel(MissionApplication) private readonly applications: typeof MissionApplication,
        @InjectModel(User) private readonly users: typeof User,
        @InjectModel(StudentProfile) private readonly profiles: typeof StudentProfile,
        private readonly usersService: UsersService,
        @InjectConnection() private readonly sequelize: Sequelize,
        private readonly cache: CacheService,
    ) {}

    async create(missionId: number, reviewerId: number, input: ReviewCreationDto) {
        const { reviewedId, rating, comment } = input;
        if (reviewerId === reviewedId) throw new ForbiddenException('Vous ne pouvez pas vous noter');

        try {
            const review = await this.sequelize.transaction(async (transaction) => {
                const mission = await this.missions.findByPk(missionId, {
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!mission) throw new NotFoundException('Mission introuvable');
                if (mission.status !== 'COMPLETED') {
                    throw new ConflictException('La mission doit être terminée');
                }

                if (mission.authorId !== reviewerId && mission.authorId !== reviewedId) {
                    throw new ForbiddenException('Avis non autorisé pour cette mission');
                }
                const studentId = mission.authorId === reviewerId ? reviewedId : reviewerId;
                const application = await this.applications.findOne({
                    where: { missionId, userId: studentId, status: MissionApplicationStatus.ACCEPTED },
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!application) throw new ForbiddenException('La candidature doit être acceptée');

                const createdAt = new Date();
                return this.reviews.create({
                    missionId,
                    reviewerId,
                    reviewedId,
                    rating,
                    comment: comment ?? null,
                    status: ReviewStatus.PENDING,
                    createdAt,
                    publishedAt: new Date(createdAt.getTime() + publicationDelayMs),
                }, { transaction });
            });
            await this.cache.invalidate(publicReviewsKey(reviewedId));
            return review;
        } catch (error) {
            if (error instanceof UniqueConstraintError) {
                throw new ConflictException('Un avis existe déjà pour cette mission');
            }
            throw error;
        }
    }

    findEligible(reviewerId: number) {
        return this.sequelize.query<{ missionId: number; reviewedUserId: number }>(`
            SELECT m.id AS "missionId",
                   CASE WHEN m.author_id = :reviewerId THEN a.user_id::integer
                        ELSE m.author_id END AS "reviewedUserId"
            FROM missions m
            JOIN mission_applications a ON a.mission_id = m.id AND a.status = 'ACCEPTED'
            WHERE m.status = 'COMPLETED'
              AND m.deleted_at IS NULL
              AND m.author_id <> a.user_id
              AND (m.author_id = :reviewerId OR a.user_id = :reviewerId)
              AND NOT EXISTS (
                  SELECT 1 FROM reviews r
                  WHERE r.mission_id = m.id AND r.reviewer_id = :reviewerId
              )
        `, { replacements: { reviewerId }, type: QueryTypes.SELECT });
    }

    async findPublic(reviewedId: number) {
        const reviews = await this.cache.getOrSet(publicReviewsKey(reviewedId), async () => {
            const rows = await this.reviews.findAll({
                where: {
                    reviewedId,
                    status: ReviewStatus.PUBLISHED,
                    publishedAt: { [Op.lte]: new Date() },
                },
                order: [['publishedAt', 'DESC'], ['id', 'DESC']],
            });
            return rows.map(({ id, missionId, reviewerId, reviewedId, rating, comment, createdAt, publishedAt }) => ({
                id, missionId, reviewerId, reviewedId, rating, comment,
                createdAt: createdAt.toISOString(),
                publishedAt: publishedAt.toISOString(),
            }));
        });
        if (!reviews.length) return [];

        const reviewerIds = [...new Set(reviews.map(({ reviewerId }) => reviewerId))];
        const missionIds = [...new Set(reviews.map(({ missionId }) => missionId))];
        const [users, profiles, missions] = await Promise.all([
            this.users.findAll({
                attributes: ['id', 'firstName', 'avatarKey'],
                where: { id: reviewerIds },
            }),
            this.profiles.findAll({ attributes: ['userId'], where: { userId: reviewerIds } }),
            this.missions.findAll({
                attributes: ['id', 'title', 'deletedAt', 'categoryId'],
                where: { id: missionIds },
                paranoid: false,
            }),
        ]);
        const publicProfiles = new Set(profiles.map(({ userId }) => Number(userId)));
        const reviewers = new Map(await Promise.all(users.map(async (user) => [
            user.id,
            {
                reviewerFirstName: user.firstName?.trim() || null,
                reviewerAvatarUrl: await this.usersService.getAvatarUrl(user.avatarKey).catch(() => null),
                reviewerHasPublicProfile: publicProfiles.has(user.id),
            },
        ] as const)));
        const missionsById = new Map(missions.map((mission) => [Number(mission.id), mission]));
        return reviews.map((review) => {
            const reviewer = reviewers.get(review.reviewerId);
            const mission = missionsById.get(review.missionId);
            return {
                ...review,
                reviewerFirstName: reviewer?.reviewerFirstName ?? null,
                reviewerAvatarUrl: reviewer?.reviewerAvatarUrl ?? null,
                reviewerHasPublicProfile: reviewer?.reviewerHasPublicProfile ?? false,
                missionTitle: mission?.title ?? null,
                missionCategoryId: mission?.categoryId ?? null,
                missionAvailable: !!mission && !mission.deletedAt,
            };
        });
    }

    async remove(id: number, reviewerId: number) {
        const [, reviews] = await this.reviews.update({ status: ReviewStatus.REMOVED }, {
            where: { id, reviewerId },
            returning: true,
        });
        const review = reviews[0];
        if (!review) throw new NotFoundException('Avis introuvable');
        await this.cache.invalidate(publicReviewsKey(review.reviewedId));
    }

    async publishDue() {
        const [count, reviews] = await this.reviews.update({ status: ReviewStatus.PUBLISHED }, {
            where: { status: ReviewStatus.PENDING, publishedAt: { [Op.lte]: new Date() } },
            returning: ['reviewed_id'],
        });
        const keys = [...new Set(reviews.map(({ reviewedId }) => publicReviewsKey(reviewedId)))];
        if (keys.length) await this.cache.invalidate(...keys);
        return count;
    }
}
