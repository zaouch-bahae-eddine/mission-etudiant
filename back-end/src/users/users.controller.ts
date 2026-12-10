import {
    Body,
    Controller,
    Delete,
    Get,
    Header,
    HttpCode,
    HttpException,
    HttpStatus,
    NotFoundException,
    UnauthorizedException,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    Put,
    Query,
    UploadedFile,
    UseGuards,
    UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { UsersService } from './users.service.js';
import {
    userSchema,
    userProfileUpdateSchema,
    type UserProfileUpdateDto,
    type UserUpdateDto,
    UserUpdateSchema,
    type UserDto,
} from './dto/user.dto.js';
import {
    paginationFilterSchema,
    type PaginationFilterDto,
} from '../pagination/pagination.js';
import { User } from './user.model.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwtAuth.guard.js';

@Controller('users')
export class UsersController {
    constructor(private readonly usersService: UsersService) {}

    @Get('me')
    @UseGuards(JwtAuthGuard)
    @Header('Cache-Control', 'private, no-store')
    async getProfile(@CurrentUser() user: User | null) {
        if (!user) throw new UnauthorizedException();
        return {
            id: user.id,
            ...this.accountInfo(user),
            avatarUrl: await this.usersService.getAvatarUrl(user.avatarKey),
        };
    }

    @Patch('me')
    @UseGuards(JwtAuthGuard)
    @Header('Cache-Control', 'private, no-store')
    async updateMyProfile(
        @CurrentUser() user: User,
        @Body({ schema: userProfileUpdateSchema }) data: UserProfileUpdateDto,
    ) {
        const updated = await this.usersService.update(user.id, {
            ...data,
            ...(data.phone !== undefined && data.phone !== user.phone
                ? { phoneVerifiedAt: null }
                : {}),
        });
        if (!updated) throw new NotFoundException();
        return this.accountInfo(updated);
    }

    private accountInfo(user: User) {
        return {
            firstName: user.firstName,
            lastName: user.lastName,
            email: user.email,
            phone: user.phone,
            city: user.city,
            postalCode: user.postalCode,
        };
    }

    @Put('me/avatar')
    @UseGuards(JwtAuthGuard)
    @UseInterceptors(
        FileInterceptor('file', {
            limits: { fileSize: 5 * 1024 * 1024, fields: 0 },
        }),
    )
    uploadAvatar(
        @CurrentUser() user: User,
        @UploadedFile() file: Express.Multer.File | undefined,
    ) {
        return this.usersService.uploadAvatar(user.id, file);
    }

    @Delete('me/avatar')
    @UseGuards(JwtAuthGuard)
    @HttpCode(HttpStatus.NO_CONTENT)
    async deleteAvatar(@CurrentUser() user: User) {
        await this.usersService.deleteAvatar(user.id);
    }

    @Get()
    @UseGuards(JwtAuthGuard)
    async getAllUsers(
        @Query({ schema: paginationFilterSchema }) query: PaginationFilterDto,
    ) {
        return await this.usersService.findAll(query);
    }

    @Post()
    async createUser(@Body({ schema: userSchema }) user: UserDto) {
        return this.usersService.create(user);
    }

    @Patch(':id')
    @UseGuards(JwtAuthGuard)
    async updateUser(
        @Param('id', ParseIntPipe) userId: number,
        @Body({ schema: UserUpdateSchema }) user: UserUpdateDto,
        @CurrentUser() currentUser: User,
    ) {
        if (currentUser.id !== userId) {
            throw new HttpException('Action not allowed', HttpStatus.FORBIDDEN);
        }
        const passwordHash = user.password
            ? await this.usersService.hashPassword(user.password)
            : undefined;

        return this.usersService.update(userId, { ...user, passwordHash });
    }

    @Delete(':id')
    @UseGuards(JwtAuthGuard)
    async deleteUser(
        @Param('id', ParseIntPipe) id: number,
        @CurrentUser() currentUser: User,
    ) {
        if (currentUser.id !== id) {
            throw new HttpException('Action not allowed', HttpStatus.FORBIDDEN);
        }
        return this.usersService.delete(id);
    }
}
