import {
    BadRequestException,
    Body,
    Controller,
    DefaultValuePipe,
    Delete,
    ForbiddenException,
    Get,
    Header,
    HttpCode,
    NotFoundException,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    Put,
    Query,
    UploadedFiles,
    UseGuards,
    UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import z from 'zod';
import { MissionApplicationsRepository } from '../mission-applications/mission-applications.repository.js';
import { missionPageSize, MissionsService } from './missions.service.js';
import {
    paginationFilterSchema,
    type PaginationFilterDto,
} from '../pagination/pagination.js';
import {
    type MissionCreationDto,
    missionCreationSchema,
    type MissionFeedDto,
    missionFeedSchema,
    type MissionStatusUpdateDto,
    missionStatusUpdateSchema,
    type MissionUpdateDto,
    missionUpdateSchema,
} from './dto/mission.dto.js';
import { decodeCursor, encodeCursor } from '../pagination/cursor.js';
import { Mission } from './mission.model.js';
import { JwtAuthGuard } from '../auth/jwtAuth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { User } from '../users/user.model.js';
import { UsersService } from '../users/users.service.js';
import { StudentProfile } from '../student/profile/student-profile.model.js';
import { InjectModel } from '@nestjs/sequelize';
import { MAX_MISSION_IMAGE_BYTES, MAX_MISSION_IMAGES, MissionImagesService } from './mission-images.service.js';

const imageMissionIdSchema = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2_147_483_647));
const imageIdSchema = z.string().regex(/^[1-9]\d{0,18}$/)
    .refine((id) => id.length < 19 || id <= '9223372036854775807');
const imageFiles = (fields: number) => FilesInterceptor('images', MAX_MISSION_IMAGES, {
    limits: { fields, files: MAX_MISSION_IMAGES, fileSize: MAX_MISSION_IMAGE_BYTES + 1 },
});

@UseGuards(JwtAuthGuard)
@Controller(['mission', 'missions'])
export class MissionController {
    constructor(
        private readonly missionsService: MissionsService,
        private readonly images: MissionImagesService,
        private readonly applications: MissionApplicationsRepository,
        @InjectModel(User)
        private readonly users: typeof User,
        @InjectModel(StudentProfile)
        private readonly profiles: typeof StudentProfile,
        private readonly usersService: UsersService,
    ) {}

    @Get()
    @Header('Cache-Control', 'private, no-store')
    async getAllMission(
        @Query({ schema: paginationFilterSchema }) query: PaginationFilterDto,
    ): Promise<Mission[]> {
        return this.images.attachImages(await this.missionsService.findAll(query));
    }

    @Get('feed')
    @Header('Cache-Control', 'private, no-store')
    async getFeed(
        @Query('cursor') cursor: string | undefined,
        @CurrentUser() user: User,
        @Query({ schema: missionFeedSchema }) filters: MissionFeedDto = {},
    ) {
        const sort = filters.sort ?? 'recent';
        const scope = JSON.stringify(['mission-feed', user.id, sort, filters.q, filters.city,
            filters.postalCode, [...(filters.categories ?? [])].sort((a, b) => a - b)]);
        const orderValue = sort.startsWith('price')
            ? z.string().regex(/^-?\d{1,8}\.\d{2}$/)
            : z.iso.datetime();
        const boundary = decodeCursor(cursor, scope, z.object({
            id: z.number().int().positive().max(2_147_483_647),
            value: orderValue,
        }), () => new BadRequestException('Curseur invalide'));
        const { rows, hasMore } = await this.missionsService.findFeedPage(filters, boundary);
        const last = rows.at(-1);
        const nextCursor = hasMore && last ? encodeCursor(scope, {
            id: last.mission.id, value: last.value,
        }) : null;
        const missions = await this.withAuthors(rows.map(({ mission }) => mission), true);
        const statuses = await this.applications.findStatusesByMissionIds(
            user.id,
            missions.map(({ id }) => id),
        );
        return {
            nextCursor,
            missions: missions.map((mission) => ({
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
        const [missions, statuses, counts] = await Promise.all([
            this.withAuthors([mission], !ownMission),
            ownMission ? new Map() : this.applications.findStatusesByMissionIds(user.id, [id]),
            ownMission ? this.applications.countByMissionIds([id]) : undefined,
        ]);
        return {
            ...missions[0], ownMission, applicationStatus: statuses.get(String(id)) ?? null,
            ...(counts && { applicationCount: counts.get(id) ?? 0 }),
        };
    }

    private async missionPage(page: number, authorId: number) {
        if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) {
            throw new BadRequestException('Page invalide');
        }
        const pageSize = missionPageSize;
        const { rows: missions, count: totalRecords } =
            await this.missionsService.findOwnedPage(authorId, page);
        const [items, counts] = await Promise.all([
            this.withAuthors(missions, false),
            this.applications.countByMissionIds(missions.map(({ id }) => id)),
        ]);
        return {
            missions: items.map((item) => ({ ...item, applicationCount: counts.get(item.id) ?? 0 })),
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
            this.images.attachImages(missions),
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
    @UseInterceptors(imageFiles(7))
    async createMission(
        @Body({ schema: missionCreationSchema }) mission: MissionCreationDto,
        @CurrentUser() user: User,
        @UploadedFiles() files: Express.Multer.File[] = [],
    ): Promise<Mission> {
        if (mission.authorId !== undefined && mission.authorId !== user.id) {
            throw new ForbiddenException();
        }
        return this.images.createMission({ ...mission, authorId: user.id }, files);
    }

    @Post(':id/images')
    @UseInterceptors(imageFiles(0))
    addImages(
        @Param('id', { schema: imageMissionIdSchema }) id: number,
        @CurrentUser() user: User,
        @UploadedFiles() files: Express.Multer.File[] = [],
    ) {
        return this.images.add(id, user.id, files);
    }

    @Delete(':id/images/:imageId')
    @HttpCode(204)
    deleteImage(
        @Param('id', { schema: imageMissionIdSchema }) id: number,
        @Param('imageId', { schema: imageIdSchema }) imageId: string,
        @CurrentUser() user: User,
    ) {
        return this.images.remove(id, imageId, user.id);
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

    @Patch(':id/status')
    async updateMissionStatus(
        @Param('id', ParseIntPipe) id: number,
        @Body({ schema: missionStatusUpdateSchema }) { status }: MissionStatusUpdateDto,
        @CurrentUser() user: User,
    ): Promise<Mission> {
        if (!Number.isSafeInteger(id) || id < 1 || id > 2_147_483_647) throw new NotFoundException();
        const updated = await this.missionsService.updateStatus(id, status, user.id);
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
