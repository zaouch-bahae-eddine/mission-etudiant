import {
    BadRequestException,
    Body,
    Controller,
    DefaultValuePipe,
    Delete,
    ForbiddenException,
    Get,
    Header,
    NotFoundException,
    Param,
    ParseIntPipe,
    Post,
    Put,
    Query,
    UseGuards,
} from '@nestjs/common';
import { MissionApplicationsRepository } from '../mission-applications/mission-applications.repository.js';
import { MissionsService } from './missions.service.js';
import {
    paginationFilterSchema,
    type PaginationFilterDto,
} from '../pagination/pagination.js';
import {
    type MissionCreationDto,
    missionCreationSchema,
    type MissionUpdateDto,
    missionUpdateSchema,
} from './dto/mission.dto.js';
import { Mission } from './mission.model.js';
import { JwtAuthGuard } from '../auth/jwtAuth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { User } from '../users/user.model.js';
import { UsersService } from '../users/users.service.js';
import { StudentProfile } from '../student/profile/student-profile.model.js';
import { InjectModel } from '@nestjs/sequelize';

@UseGuards(JwtAuthGuard)
@Controller('mission')
export class MissionController {
    constructor(
        private readonly missionsService: MissionsService,
        private readonly applications: MissionApplicationsRepository,
        @InjectModel(User)
        private readonly users: typeof User,
        @InjectModel(StudentProfile)
        private readonly profiles: typeof StudentProfile,
        private readonly usersService: UsersService,
    ) {}

    @Get()
    async getAllMission(
        @Query({ schema: paginationFilterSchema }) query: PaginationFilterDto,
    ): Promise<Mission[]> {
        return await this.missionsService.findAll(query);
    }

    @Get('feed')
    @Header('Cache-Control', 'private, no-store')
    async getFeed(
        @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
        @CurrentUser() user: User,
    ) {
        const data = await this.missionPage(page);
        const statuses = await this.applications.findStatusesByMissionIds(
            user.id,
            data.missions.map(({ id }) => id),
        );
        return {
            ...data,
            missions: data.missions.map((mission) => ({
                ...mission,
                ownMission: mission.authorId === user.id,
                applicationStatus: statuses.get(String(mission.id)) ?? null,
            })),
        };
    }

    @Get('me')
    @Header('Cache-Control', 'private, no-store')
    async getMine(
        @CurrentUser() user: User,
        @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    ) {
        return this.missionPage(page, user.id);
    }

    @Get(':id')
    @Header('Cache-Control', 'private, no-store')
    async getOne(
        @Param('id', ParseIntPipe) id: number,
        @CurrentUser() user: User,
    ) {
        if (!Number.isSafeInteger(id) || id < 1 || id > 2_147_483_647) throw new NotFoundException();
        const mission = await this.missionsService.findOne(id);
        if (!mission) throw new NotFoundException();
        const ownMission = mission.authorId === user.id;
        const [missions, statuses] = await Promise.all([
            this.withAuthors([mission], !ownMission),
            ownMission ? new Map() : this.applications.findStatusesByMissionIds(user.id, [id]),
        ]);
        return { ...missions[0], ownMission, applicationStatus: statuses.get(String(id)) ?? null };
    }

    private async missionPage(page: number, authorId?: number) {
        if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) {
            throw new BadRequestException('Page invalide');
        }
        const pageSize = 12;
        const { rows: missions, count: totalRecords } =
            await this.missionsService.findPage(page, pageSize, authorId);
        return {
            missions: await this.withAuthors(missions, authorId === undefined),
            totalRecords,
            pageSize,
            hasNextPage: page * pageSize < totalRecords,
        };
    }

    private async withAuthors(missions: Mission[], includePublicProfile: boolean) {
        const authorIds = [...new Set(missions.map(({ authorId }) => authorId))];
        const [authors, profiles] = authorIds.length ? await Promise.all([
            this.users.findAll({
                attributes: ['id', 'firstName', 'lastName', 'avatarKey'],
                where: { id: authorIds },
            }),
            includePublicProfile ? this.profiles.findAll({
                attributes: ['userId'],
                where: { userId: authorIds },
            }) : [],
        ]) : [[], []];
        const publicProfiles = new Set(profiles.map(({ userId }) => userId));
        const identities = new Map(await Promise.all(authors.map(async (author) => [
            author.id,
            {
                name: [author.firstName, author.lastName].filter(Boolean).join(' '),
                avatarUrl: includePublicProfile
                    ? await this.usersService.getAvatarUrl(author.avatarKey).catch(() => null)
                    : null,
            },
        ] as const)));
        return missions.map((mission) => ({
            ...mission.get({ plain: true }),
            id: Number(mission.id),
            authorId: mission.authorId,
            authorName: identities.get(mission.authorId)?.name || null,
            authorAvatarUrl: identities.get(mission.authorId)?.avatarUrl ?? null,
            authorHasPublicProfile: publicProfiles.has(mission.authorId),
        }));
    }

    @Post()
    async createMission(
        @Body({ schema: missionCreationSchema }) mission: MissionCreationDto,
        @CurrentUser() user: User,
    ): Promise<Mission> {
        if (mission.authorId !== undefined && mission.authorId !== user.id) {
            throw new ForbiddenException();
        }
        return this.missionsService.create({ ...mission, authorId: user.id });
    }

    @Put(':id')
    async updateMission(
        @Param('id', ParseIntPipe) id: number,
        @Body({ schema: missionUpdateSchema }) mission: MissionUpdateDto,
        @CurrentUser() user: User,
    ): Promise<Mission> {
        const updated = await this.missionsService.update(id, mission, user.id);
        if (!updated) throw new NotFoundException();
        return updated;
    }

    @Delete(':id')
    async deleteMission(
        @Param('id', ParseIntPipe) id: number,
        @CurrentUser() user: User,
    ): Promise<boolean> {
        if (!(await this.missionsService.delete(id, user.id))) throw new NotFoundException();
        return true;
    }
}
