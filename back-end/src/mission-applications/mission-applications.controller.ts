import {
    Body,
    Controller,
    Get,
    Header,
    Inject,
    Param,
    Patch,
    Post,
    UseGuards,
} from '@nestjs/common';
import z from 'zod';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwtAuth.guard.js';
import { type User } from '../users/user.model.js';
import { MissionApplicationStatus } from './mission-application.model.js';
import {
    type ApplicationDecision,
    MissionApplicationsRepository,
} from './mission-applications.repository.js';

const missionIdSchema = z
    .string()
    .regex(/^[1-9]\d{0,9}$/)
    .transform(Number)
    .pipe(z.number().max(2147483647));
const applicationIdSchema = z
    .string()
    .regex(/^[1-9]\d{0,18}$/)
    .refine((id) => id.length < 19 || id <= '9223372036854775807');
const decisionSchema = z.strictObject({
    status: z.enum([
        MissionApplicationStatus.PENDING,
        MissionApplicationStatus.ACCEPTED,
        MissionApplicationStatus.REJECTED,
    ]),
});

@UseGuards(JwtAuthGuard)
@Controller()
export class MissionApplicationsController {
    constructor(
        @Inject(MissionApplicationsRepository)
        private readonly applications: MissionApplicationsRepository,
    ) {}

    @Post('mission/:missionId/applications')
    create(
        @Param('missionId', { schema: missionIdSchema }) missionId: number,
        @CurrentUser() user: User,
    ) {
        return this.applications.create(missionId, user.id);
    }

    @Get('mission-applications/me')
    @Header('Cache-Control', 'private, no-store')
    findMine(@CurrentUser() user: User) {
        return this.applications.findMineWithMissionTitle(user.id);
    }

    @Get('mission/:missionId/applications')
    @Header('Cache-Control', 'private, no-store')
    findByMission(
        @Param('missionId', { schema: missionIdSchema }) missionId: number,
        @CurrentUser() user: User,
    ) {
        return this.applications.findCandidates(missionId, user.id);
    }

    @Patch('mission/:missionId/applications/:id')
    decide(
        @Param('missionId', { schema: missionIdSchema }) missionId: number,
        @Param('id', { schema: applicationIdSchema }) id: string,
        @Body({ schema: decisionSchema })
        { status }: { status: ApplicationDecision },
        @CurrentUser() user: User,
    ) {
        return this.applications.decide(missionId, id, user.id, status);
    }

    @Patch('mission/:missionId/applications/:id/withdraw')
    withdraw(
        @Param('missionId', { schema: missionIdSchema }) missionId: number,
        @Param('id', { schema: applicationIdSchema }) id: string,
        @CurrentUser() user: User,
    ) {
        return this.applications.withdraw(missionId, id, user.id);
    }
}
