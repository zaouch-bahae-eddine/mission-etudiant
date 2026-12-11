import { type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { MissionApplication, MissionApplicationStatus } from '../../mission-applications/mission-application.model.js';
import { MissionSpecHelper } from '../../missions/tests/mission-spec-helper.js';
import { StudentProfile } from '../../student/profile/student-profile.model.js';
import { getTestingModule } from '../../test/setup.js';
import { UserSpecHelper } from '../../users/tests/user-spec-helper.js';
import { UsersService } from '../../users/users.service.js';
import { Review, ReviewStatus } from '../review.model.js';
import { ReviewsRepository } from '../reviews.repository.js';

describe('Reviews (HTTP and publication)', () => {
    let app: INestApplication;

    beforeAll(async () => {
        app = getTestingModule().createNestApplication();
        await app.init();
    });

    afterAll(async () => {
        await app?.close();
    });

    it('restricts reviews to eligible participants and refreshes public profiles after publication and removal', async () => {
        const module = getTestingModule();
        const userHelper = new UserSpecHelper();
        const [author, student, candidate] = await Promise.all([
            userHelper.createUserSpec(),
            userHelper.createUserSpec(),
            userHelper.createUserSpec(),
        ]);
        const mission = await new MissionSpecHelper().createMissionSpec({ authorId: author.id });
        const http = request(app.getHttpServer());
        const jwt = module.get(JwtService);
        const token = (id: number) => jwt.sign({ sub: id, type: 'access' });
        const create = (reviewerId: number, reviewedId: number) =>
            http.post(`/mission/${mission.id}/reviews`).auth(token(reviewerId), { type: 'bearer' })
                .send({ reviewedId, rating: 5, comment: 'Très bien' });
        const publicPath = `/users/${student.id}/reviews`;
        const eligibility = (id: number) => http.get('/reviews/eligible').auth(token(id), { type: 'bearer' });
        const targetsForMission = (body: { missionId: number; reviewedUserId: number }[]) =>
            body.filter((target) => target.missionId === mission.id).map((target) => target.reviewedUserId);
        try {
            await StudentProfile.create({ userId: student.id, bio: 'Aide aux devoirs' });
            await MissionApplication.bulkCreate([
                { missionId: mission.id, userId: student.id, status: MissionApplicationStatus.ACCEPTED },
                { missionId: mission.id, userId: candidate.id, status: MissionApplicationStatus.PENDING },
            ]);
            await create(author.id, student.id).expect(409);
            await eligibility(author.id).expect(200).expect(({ body }) =>
                expect(targetsForMission(body)).toEqual([]));
            await mission.update({ status: 'COMPLETED' });

            await http.post(`/mission/${mission.id}/reviews`).send({ reviewedId: student.id, rating: 5 }).expect(401);
            await create(author.id, author.id).expect(403);
            await create(author.id, candidate.id).expect(403);
            await create(candidate.id, author.id).expect(403);
            await create(student.id, candidate.id).expect(403);
            await http.get('/reviews/eligible').expect(401);
            await eligibility(author.id).expect(200).expect(({ body }) =>
                expect(targetsForMission(body)).toEqual([student.id]));
            await eligibility(student.id).expect(200).expect(({ body }) =>
                expect(targetsForMission(body)).toEqual([author.id]));
            await eligibility(candidate.id).expect(200).expect(({ body }) =>
                expect(targetsForMission(body)).toEqual([]));

            const { body: review } = await create(author.id, student.id).expect(201);
            expect(review.status).toBe(ReviewStatus.PENDING);
            expect(Date.parse(review.publishedAt) - Date.parse(review.createdAt)).toBe(72 * 60 * 60 * 1000);
            await create(author.id, student.id).expect(409);
            await MissionApplication.update({ status: MissionApplicationStatus.ACCEPTED }, {
                where: { missionId: mission.id, userId: candidate.id },
            });
            await create(author.id, candidate.id).expect(409);
            await eligibility(author.id).expect(200).expect(({ body }) =>
                expect(targetsForMission(body)).toEqual([]));
            const { body: reciprocal } = await create(student.id, author.id).expect(201);
            await http.get(publicPath).expect(200, { reviews: [], nextCursor: null });

            const repository = module.get(ReviewsRepository);
            expect(await repository.publicSummary(student.id)).toEqual({ count: 0, average: null });
            await repository.publishDue();
            expect((await Review.findByPk(review.id))?.status).toBe(ReviewStatus.PENDING);
            await Review.update({ publishedAt: new Date(0) }, { where: { id: review.id } });
            await repository.publishDue();
            await http.get(publicPath).expect(200).expect(({ body }) =>
                expect(body.reviews).toMatchObject([{
                    id: review.id,
                    rating: 5,
                    reviewerFirstName: author.firstName.trim(),
                    reviewerAvatarUrl: null,
                    reviewerHasPublicProfile: false,
                    missionTitle: mission.title,
                    missionAvailable: true,
                }]));
            await StudentProfile.create({ userId: author.id, bio: 'Présentation' });
            await mission.update({ title: 'Mission réalisée' });
            await http.get(`/students/public/${student.id}`).expect(200).expect(({ body }) => {
                expect(body).toMatchObject({
                    reviewsNextCursor: null, reviewSummary: { count: 1, average: 5 },
                    reviews: [{ id: review.id, reviewerHasPublicProfile: true, missionTitle: 'Mission réalisée' }],
                });
            });

            const deletePath = `/reviews/${review.id}`;
            await http.delete(deletePath).auth(token(student.id), { type: 'bearer' }).expect(404);
            await http.delete(deletePath).auth(token(author.id), { type: 'bearer' }).expect(204);
            expect(await repository.publicSummary(student.id)).toEqual({ count: 0, average: null });
            await repository.publishDue();
            await http.get(publicPath).expect(200, { reviews: [], nextCursor: null });
            expect((await Review.findByPk(review.id))?.status).toBe(ReviewStatus.REMOVED);
            expect((await Review.findByPk(reciprocal.id))?.status).toBe(ReviewStatus.PENDING);
            await create(author.id, student.id).expect(409);
        } finally {
            await Review.destroy({ where: { missionId: mission.id } });
            await MissionApplication.destroy({ where: { missionId: mission.id } });
            await StudentProfile.destroy({ where: { userId: [student.id, author.id] }, force: true });
            await mission.destroy({ force: true });
            const users = module.get(UsersService);
            await Promise.all([author, student, candidate].map(({ id }) => users.delete(id)));
        }
    });
});
