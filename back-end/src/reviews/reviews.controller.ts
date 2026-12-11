import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwtAuth.guard.js';
import { type User } from '../users/user.model.js';
import { reviewCreationSchema, reviewPathIdSchema, type ReviewCreationDto } from './review.dto.js';
import { ReviewsRepository } from './reviews.repository.js';

@Controller()
export class ReviewsController {
    constructor(private readonly reviews: ReviewsRepository) {}

    @Post('mission/:missionId/reviews')
    @UseGuards(JwtAuthGuard)
    create(
        @Param('missionId', { schema: reviewPathIdSchema }) missionId: number,
        @CurrentUser() user: User,
        @Body({ schema: reviewCreationSchema }) input: ReviewCreationDto,
    ) {
        return this.reviews.create(missionId, user.id, input);
    }

    @Get('users/:id/reviews')
    @Header('Cache-Control', 'no-store')
    findPublic(
        @Param('id', { schema: reviewPathIdSchema }) id: number,
        @Query('cursor') cursor?: string,
    ) {
        return this.reviews.findPublic(id, cursor);
    }

    @Get('reviews/eligible')
    @UseGuards(JwtAuthGuard)
    @Header('Cache-Control', 'private, no-store')
    findEligible(@CurrentUser() user: User) {
        return this.reviews.findEligible(user.id);
    }

    @Delete('reviews/:id')
    @UseGuards(JwtAuthGuard)
    @HttpCode(204)
    remove(
        @Param('id', { schema: reviewPathIdSchema }) id: number,
        @CurrentUser() user: User,
    ) {
        return this.reviews.remove(id, user.id);
    }
}
