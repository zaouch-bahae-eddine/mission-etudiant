import {
    BadRequestException,
    Controller,
    DefaultValuePipe,
    Get,
    Header,
    NotFoundException,
    Param,
    ParseIntPipe,
    Query,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { CacheService } from '../cache/cache.service.js';
import { studentDirectoryKey } from './student-cache-keys.js';
import { User } from '../users/user.model.js';
import { UsersService } from '../users/users.service.js';
import { MissionsService } from '../missions/missions.service.js';
import { ReviewsRepository } from '../reviews/reviews.repository.js';
import { StudentAvailabilityService } from './availability/student-availability.service.js';
import { StudentProfile } from './profile/student-profile.model.js';
import { StudentSkillService } from './student-skills/student-skill.service.js';
import { StudentVerificationRepository } from './verification/student-verification.repository.js';

const pageSize = 12;
const publicAccount = {
    model: User,
    required: true,
    attributes: ['firstName', 'lastName', 'avatarKey', 'city'],
};

@Controller('students/public')
export class PublicStudentController {
    constructor(
        @InjectModel(StudentProfile)
        private readonly profiles: typeof StudentProfile,
        private readonly usersService: UsersService,
        private readonly skillsService: StudentSkillService,
        private readonly availabilityService: StudentAvailabilityService,
        private readonly verifications: StudentVerificationRepository,
        private readonly missionsService: MissionsService,
        private readonly reviews: ReviewsRepository,
        private readonly cache: CacheService,
    ) {}

    @Get()
    @Header('Cache-Control', 'no-store')
    async list(@Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number) {
        if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) {
            throw new BadRequestException('Page invalide');
        }
        const load = async () => {
            const { rows, count } = await this.profiles.findAndCountAll({
                attributes: ['userId', 'university', 'studentField', 'hourly_rate', 'isAvailable'],
                include: [publicAccount],
                order: [['userId', 'DESC']],
                offset: (page - 1) * pageSize,
                limit: pageSize,
            });
            return { profiles: rows.map((profile) => this.previewData(profile)), totalRecords: count };
        };
        const { profiles, totalRecords } = page === 1
            ? await this.cache.getOrSet(studentDirectoryKey, load, 60, { module: 'students' })
            : await load();
        return {
            students: await Promise.all(profiles.map((profile) => this.withAvatar(profile))),
            totalRecords,
            pageSize,
            hasNextPage: page * pageSize < totalRecords,
        };
    }

    @Get(':id')
    @Header('Cache-Control', 'no-store')
    async get(@Param('id', ParseIntPipe) id: number) {
        if (!Number.isSafeInteger(id) || id < 1 || id > 2_147_483_647) {
            throw new NotFoundException();
        }
        const profile = await this.profiles.findByPk(id, { include: [publicAccount] });
        if (!profile) throw new NotFoundException();

        const [preview, skills, availability, status, reviewPage, reviewSummary] = await Promise.all([
            this.withAvatar(this.previewData(profile)),
            this.skillsService.listSkills(id),
            this.availabilityService.listForStudent(id),
            this.verifications.findLatestStatusByUserId(id),
            this.reviews.findPublic(id),
            this.reviews.publicSummary(id),
        ]);
        return {
            ...preview,
            bio: profile.bio,
            studyLevel: profile.studentLevel,
            experience: profile.experience,
            hasDrivingLicense: profile.hasDrivingLicense,
            hasVehicle: profile.hasVehicle,
            travelRadiusKm: profile.travel_radius_km,
            verified: status === 'VERIFIED',
            reviews: reviewPage.reviews,
            reviewsNextCursor: reviewPage.nextCursor,
            reviewSummary,
            skills: skills.map(({ id, name }) => ({ id: Number(id), name })),
            availability: availability.map(({ id, dayOfWeek, startTime, endTime }) => ({
                id: Number(id), dayOfWeek, startTime, endTime,
            })),
        };
    }

    @Get(':id/missions')
    @Header('Cache-Control', 'no-store')
    async missions(
        @Param('id', ParseIntPipe) id: number,
        @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    ) {
        if (!Number.isSafeInteger(id) || id < 1 || id > 2_147_483_647) throw new NotFoundException();
        if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) {
            throw new BadRequestException('Page invalide');
        }
        if (!await this.profiles.findByPk(id, { attributes: ['userId'], include: [publicAccount] })) {
            throw new NotFoundException();
        }
        const { rows, count } = page === 1
            ? await this.missionsService.findOwnedPage(id, page, pageSize)
            : await this.missionsService.findPage(page, pageSize, id);
        return {
            missions: rows.map(({ id, title, description, location, datetime, price, categoryId }) => ({
                id, title, description, location, datetime, price, categoryId,
            })),
            totalRecords: count,
            pageSize,
        };
    }

    private previewData(profile: StudentProfile) {
        const { firstName, lastName, avatarKey, city } = profile.user;
        const initial = Array.from(lastName?.trim() ?? '')[0];
        return {
            id: profile.userId,
            name: [firstName?.trim(), initial ? initial.toUpperCase() + '.' : ''].filter(Boolean).join(' '),
            city,
            avatarKey,
            university: profile.university,
            studyField: profile.studentField,
            hourlyRate: profile.hourly_rate,
            isAvailable: profile.isAvailable,
        };
    }

    private async withAvatar({ avatarKey, ...profile }: ReturnType<PublicStudentController['previewData']>) {
        return { ...profile, avatarUrl: await this.usersService.getAvatarUrl(avatarKey).catch(() => null) };
    }
}
