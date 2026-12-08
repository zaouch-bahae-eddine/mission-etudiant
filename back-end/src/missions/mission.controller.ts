import {
    BadRequestException,
    Body,
    Controller,
    DefaultValuePipe,
    Delete,
    Get,
    Header,
    Param,
    ParseIntPipe,
    Post,
    Put,
    Query,
    UseGuards,
} from '@nestjs/common';
import { MissionsService } from './missions.service.js';
import {
    paginationFilterSchema,
    type PaginationFilterDto,
} from '../pagination/pagination.js';
import {
    type MissionDto,
    missionSchema,
    type MissionUpdateDto,
    missionUpdateSchema,
} from './dto/mission.dto.js';
import { Mission } from './mission.model.js';
import { JwtAuthGuard } from '../auth/jwtAuth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { type User } from '../users/user.model.js';

@UseGuards(JwtAuthGuard)
@Controller('mission')
export class MissionController {
    constructor(private readonly missionsService: MissionsService) {}

    @Get()
    async getAllMission(
        @Query({ schema: paginationFilterSchema }) query: PaginationFilterDto,
    ): Promise<Mission[]> {
        return await this.missionsService.findAll(query);
    }

    @Get('feed')
    async getFeed(@Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number) {
        return this.missionPage(page);
    }

    @Get('me')
    @Header('Cache-Control', 'private, no-store')
    async getMine(
        @CurrentUser() user: User,
        @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    ) {
        return this.missionPage(page, user.id);
    }

    private async missionPage(page: number, authorId?: number) {
        if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) {
            throw new BadRequestException('Page invalide');
        }
        const pageSize = 12;
        const { rows: missions, count: totalRecords } =
            await this.missionsService.findPage(page, pageSize, authorId);
        return { missions, totalRecords, pageSize, hasNextPage: page * pageSize < totalRecords };
    }

    @Post()
    async createMission(
        @Body({ schema: missionSchema }) mission: MissionDto,
    ): Promise<Mission> {
        return await this.missionsService.create(mission);
    }

    @Put(':id')
    async updateMission(
        @Param('id') id: number,
        @Body({ schema: missionUpdateSchema }) mission: MissionUpdateDto,
    ): Promise<Mission | null> {
        return await this.missionsService.update(id, mission);
    }

    @Delete(':id')
    async deleteMission(@Param('id') id: number): Promise<boolean> {
        return await this.missionsService.delete(id);
    }
}
