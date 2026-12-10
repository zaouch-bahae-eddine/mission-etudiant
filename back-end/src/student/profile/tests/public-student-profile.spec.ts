import { type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { getTestingModule } from '../../../test/setup.js';
import { Mission } from '../../../missions/mission.model.js';
import { MissionSpecHelper } from '../../../missions/tests/mission-spec-helper.js';
import { UserSpecHelper } from '../../../users/tests/user-spec-helper.js';
import { UsersService } from '../../../users/users.service.js';
import { StudentAvailabilityService } from '../../availability/student-availability.service.js';
import { SkillService } from '../../skills/skill.service.js';
import { StudentSkillService } from '../../student-skills/student-skill.service.js';
import { StudentVerification } from '../../verification/student-verification.model.js';
import { StudentVerificationRepository } from '../../verification/student-verification.repository.js';
import { StudentProfileService } from '../student-profile.service.js';

describe('Public student profiles (HTTP)', () => {
    let app: INestApplication;

    beforeAll(async () => {
        app = getTestingModule().createNestApplication();
        await app.init();
    });

    afterAll(async () => {
        await app?.close();
    });

    it('serves a public profile and refuses changes by other accounts', async () => {
        const module = getTestingModule();
        const users = module.get(UsersService);
        const helper = new UserSpecHelper();
        const owner = await helper.createUserSpec({
            firstName: 'Camille', lastName: 'Martin', phone: '0612345678', city: 'Lyon', postalCode: '69001',
        });
        const visitor = await helper.createUserSpec();
        const skillService = module.get(SkillService);
        const skill = await skillService.create({ name: 'Soutien scolaire' });
        const http = request(app.getHttpServer());
        const token = module.get(JwtService).sign({ sub: visitor.id, type: 'access' });
        const path = '/students/public/' + owner.id;
        const missionIds: number[] = [];

        try {
            await module.get(StudentProfileService).create({
                userId: owner.id, bio: 'Aide aux devoirs', university: 'Université de Lyon',
            });
            await module.get(StudentSkillService).create({ studentId: owner.id, skillId: skill.id });
            await module.get(StudentAvailabilityService).create({
                studentId: owner.id, dayOfWeek: 1, startTime: '09:00', endTime: '11:00',
            });
            await module.get(StudentVerificationRepository).create({ userId: owner.id, status: 'VERIFIED' });

            const directory = await http.get('/students/public').expect(200);
            expect(directory.body.students).toEqual(expect.arrayContaining([
                expect.objectContaining({ id: owner.id, name: 'Camille M.', city: 'Lyon' }),
            ]));

            const { body } = await http.get(path).expect(200);
            expect(body).toMatchObject({
                name: 'Camille M.',
                verified: true,
                university: 'Université de Lyon',
                bio: 'Aide aux devoirs',
                skills: [{ id: skill.id, name: 'Soutien scolaire' }],
                availability: [{ dayOfWeek: 1, startTime: '09:00', endTime: '11:00' }],
            });
            for (const key of ['email', 'phone', 'postalCode', 'lastName', 'avatarKey', 'passwordHash', 'studentVerification']) {
                expect(body).not.toHaveProperty(key);
            }
            await http.get('/students/public/' + visitor.id).expect(404);
            await http.get(path + '/missions').expect(200, { missions: [], totalRecords: 0, pageSize: 12 });
            const missionHelper = new MissionSpecHelper();
            const ownedMission = await missionHelper.createMissionSpec({ authorId: owner.id });
            missionIds.push(ownedMission.id);
            const otherMission = await missionHelper.createMissionSpec({ authorId: visitor.id });
            missionIds.push(otherMission.id);
            const removedMission = await missionHelper.createMissionSpec({ authorId: owner.id });
            missionIds.push(removedMission.id);
            await removedMission.destroy();
            const publicMissions = await http.get(path + '/missions').expect(200);
            expect(publicMissions.body).toEqual({
                missions: [{
                    id: ownedMission.id, title: ownedMission.title, description: ownedMission.description,
                    location: ownedMission.location, datetime: ownedMission.datetime.toISOString(), price: ownedMission.price,
                    categoryId: null,
                }],
                totalRecords: 1,
                pageSize: 12,
            });
            await http.get('/students/public/' + visitor.id + '/missions').expect(404);
            await http.patch('/students/' + owner.id + '/profile').send({ bio: 'Modifiée' }).expect(401);
            await http.patch('/students/' + owner.id + '/profile')
                .set('Authorization', 'Bearer ' + token).send({ bio: 'Modifiée' }).expect(403);
            await http.delete('/students/' + owner.id + '/skills/' + skill.id)
                .set('Authorization', 'Bearer ' + token).expect(403);
            expect((await http.get(path).expect(200)).body).toMatchObject({ bio: 'Aide aux devoirs', skills: [{ id: skill.id }] });
        } finally {
            if (missionIds.length) await Mission.destroy({ where: { id: missionIds }, force: true });
            await StudentVerification.destroy({ where: { userId: owner.id } });
            await users.delete(owner.id);
            await users.delete(visitor.id);
            await skillService.delete(skill.id);
        }
    });
});
