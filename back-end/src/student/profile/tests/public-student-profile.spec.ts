import { type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { getRedisConnectionToken } from '@nestjs-modules/ioredis';
import type { Redis } from 'ioredis';
import { skillCatalogKey, studentAvailabilityKey, studentDirectoryKey, studentSkillsKey } from '../../student-cache-keys.js';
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
        const redis = module.get<Redis>(getRedisConnectionToken());
        const ownerPageKey = `missions:owner:page:${owner.id}`;
        const availabilityKey = studentAvailabilityKey(owner.id);
        const skillsKey = studentSkillsKey(owner.id);

        try {
            await module.get(StudentProfileService).create({
                userId: owner.id, bio: 'Aide aux devoirs', university: 'Université de Lyon',
            });
            await module.get(StudentSkillService).create({ studentId: owner.id, skillId: skill.id });
            const availability = await module.get(StudentAvailabilityService).create({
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
            expect(await redis.ttl(studentDirectoryKey)).toBeGreaterThan(55);
            expect(await redis.ttl(skillCatalogKey)).toBeGreaterThan(595);
            expect(await redis.ttl(availabilityKey)).toBeGreaterThan(115);
            expect(await redis.ttl(skillsKey)).toBeGreaterThan(115);
            const directoryCache = await redis.get(studentDirectoryKey);
            await http.get('/students/public?page=2').expect(200);
            expect(await redis.get(studentDirectoryKey)).toBe(directoryCache);
            await users.update(owner.id, { city: 'Paris' });
            expect(await redis.get(studentDirectoryKey)).toBeNull();
            expect((await http.get('/students/public').expect(200)).body.students).toContainEqual(
                expect.objectContaining({ id: owner.id, city: 'Paris' }),
            );
            await module.get(StudentProfileService).updateStudentProfile(owner.id, { university: 'Université de Paris' });
            expect(await redis.get(studentDirectoryKey)).toBeNull();

            await skillService.update(skill.id, { name: 'Mathématiques' });
            expect(await redis.get(skillCatalogKey)).toBeNull();
            await module.get(StudentAvailabilityService).updateCalendarSlot(owner.id, availability.id, {
                dayOfWeek: 1, startTime: '10:00', endTime: '12:00',
            });
            expect(await redis.get(availabilityKey)).toBeNull();
            expect((await http.get(path).expect(200)).body).toMatchObject({
                skills: [{ id: skill.id, name: 'Mathématiques' }],
                availability: [{ startTime: '10:00', endTime: '12:00' }],
            });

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
            const ownedCache = await redis.get(ownerPageKey);
            expect(JSON.parse(ownedCache!).rows).toHaveLength(1);
            const count = vi.spyOn(Mission, 'findAndCountAll');
            try {
                await http.get(path + '/missions').expect(200, publicMissions.body);
                expect(count).not.toHaveBeenCalled();
            } finally {
                count.mockRestore();
            }
            await http.get('/students/public/' + visitor.id + '/missions').expect(404);
            await http.patch('/students/' + owner.id + '/profile').send({ bio: 'Modifiée' }).expect(401);
            await http.patch('/students/' + owner.id + '/profile')
                .set('Authorization', 'Bearer ' + token).send({ bio: 'Modifiée' }).expect(403);
            await http.delete('/students/' + owner.id + '/skills/' + skill.id)
                .set('Authorization', 'Bearer ' + token).expect(403);
            expect((await http.get(path).expect(200)).body).toMatchObject({ bio: 'Aide aux devoirs', skills: [{ id: skill.id }] });
            await module.get(StudentSkillService).delete(owner.id, skill.id);
            expect(await redis.get(skillsKey)).toBeNull();
            expect((await http.get(path).expect(200)).body.skills).toEqual([]);

            await http.get('/students/public').expect(200);
            await module.get(StudentProfileService).deleteStudentProfile(owner.id);
            expect(await redis.mget(studentDirectoryKey, availabilityKey, skillsKey)).toEqual([null, null, null]);
            expect(await redis.get(ownerPageKey)).toBe(ownedCache);
            await http.get(path + '/missions').expect(404);
        } finally {
            await redis.del(ownerPageKey);
            if (missionIds.length) await Mission.destroy({ where: { id: missionIds }, force: true });
            await StudentVerification.destroy({ where: { userId: owner.id } });
            await users.delete(owner.id);
            await users.delete(visitor.id);
            await skillService.delete(skill.id);
        }
    });
});
