import {
    BadRequestException,
    Body,
    Controller,
    Delete,
    ForbiddenException,
    Get,
    Header,
    HttpCode,
    HttpStatus,
    InternalServerErrorException,
    Logger,
    NotFoundException,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    Put,
    UploadedFiles,
    UseGuards,
    UseInterceptors,
} from '@nestjs/common';
import { StudentProfileService } from './profile/student-profile.service.js';
import { StudentAvailabilityService } from './availability/student-availability.service.js';
import { StudentSkillService } from './student-skills/student-skill.service.js';
import { StudentOwnerGuard } from './student-owner.guard.js';
import {
    type StudentProfileUpdateDto,
    studentProfileUpdateSchema,
} from './profile/dto/student-profile.dto.js';
import {
    type StudentAvailabilityRegistrationDto,
    studentAvailabilityRegistrationSchema,
} from './availability/dto/student-availability.dto.js';
import {
    type StudentSkillCreateDto,
    studentSkillCreateSchema,
} from './student-skills/dto/student-skill.dto.js';
import { FilesInterceptor } from '@nestjs/platform-express';
import { extname } from 'node:path';
import { Sequelize } from 'sequelize-typescript';
import { FileManagerService } from '../file/file-manager.service.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwtAuth.guard.js';
import { type User } from '../users/user.model.js';
import { s3ManagerService } from '../s3/s3-manager.service.js';
import { StudentVerificationRepository } from './verification/student-verification.repository.js';
import { VerificationDocumentRepository } from './verification/verification-document.repository.js';

import { type VerificationStatus } from './verification/student-verification.model.js';
import { Queue } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';
import { VERIFY_IDENTITY_QUEUE } from './verification/student-verification.module.js';

@Controller('students/')
@UseGuards(JwtAuthGuard)
export class StudentController {
    private readonly logger = new Logger(StudentController.name);

    constructor(
        private readonly profileService: StudentProfileService,
        private readonly availabilityService: StudentAvailabilityService,
        private readonly studentSkillsService: StudentSkillService,
        private readonly fileManagerService: FileManagerService,
        private readonly storage: s3ManagerService,
        private readonly verificationsRepository: StudentVerificationRepository,
        private readonly verificationDocuments: VerificationDocumentRepository,
        private readonly sequelize: Sequelize,
        @InjectQueue(VERIFY_IDENTITY_QUEUE)
        private readonly queue: Queue,
    ) {}

    @Get('me/profile')
    @Header('Cache-Control', 'private, no-store')
    async getMyProfile(@CurrentUser() user: User) {
        const [profile, studentVerification] = await Promise.all([
            this.profileService.findByUserId(user.id),
            this.verificationsRepository.findLatestStatusByUserId(user.id),
        ]);
        return {
            profile: profile
                ? { ...profile.get({ plain: true }), studentVerification }
                : null,
            studentVerification,
        };
    }

    @Patch('me/profile')
    @Header('Cache-Control', 'private, no-store')
    async saveMyProfile(
        @CurrentUser() user: User,
        @Body({ schema: studentProfileUpdateSchema })
        data: StudentProfileUpdateDto,
    ) {
        return { profile: await this.profileService.saveStudentProfile(user.id, data) };
    }

    @Patch(':id/profile')
    @UseGuards(StudentOwnerGuard)
    async updateProfile(
        @Param('id') userId: number,
        @Body({ schema: studentProfileUpdateSchema })
        data: StudentProfileUpdateDto,
    ) {
        return await this.profileService.updateStudentProfile(userId, data);
    }

    @Get('me/availability')
    @Header('Cache-Control', 'private, no-store')
    async getMyAvailability(@CurrentUser() user: User) {
        return this.availabilityService.listForStudent(user.id);
    }

    @Post('me/availability')
    async createMyAvailability(
        @CurrentUser() user: User,
        @Body({ schema: studentAvailabilityRegistrationSchema }) data: StudentAvailabilityRegistrationDto,
    ) {
        return this.availabilityService.createCalendarSlot(user.id, data);
    }

    @Put('me/availability/:id')
    async updateMyAvailability(
        @CurrentUser() user: User,
        @Param('id', ParseIntPipe) id: number,
        @Body({ schema: studentAvailabilityRegistrationSchema }) data: StudentAvailabilityRegistrationDto,
    ) {
        const slot = await this.availabilityService.updateCalendarSlot(user.id, id, data);
        if (!slot) throw new NotFoundException();
        return slot;
    }

    @Delete('me/availability/:id')
    @HttpCode(HttpStatus.NO_CONTENT)
    async deleteMyAvailability(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
        if (!(await this.availabilityService.deleteCalendarSlot(user.id, id))) {
            throw new NotFoundException();
        }
    }


    @Patch(':studentId/availability')
    async updateAvailability(
        @CurrentUser() user: User,
        @Param('studentId', ParseIntPipe) studentId: number,
        @Body({ schema: studentAvailabilityRegistrationSchema })
        data: StudentAvailabilityRegistrationDto,
    ) {
        if (studentId !== user.id) throw new ForbiddenException();
        return this.availabilityService.updateForStudent(studentId, data);
    }

    @Get('me/skills')
    @Header('Cache-Control', 'private, no-store')
    async getMySkills(@CurrentUser() user: User) {
        return this.studentSkillsService.listSkills(user.id);
    }

    @Get('me/skills/catalog')
    @Header('Cache-Control', 'private, no-store')
    async getMySkillCatalog(@CurrentUser() user: User) {
        const [catalog, links] = await Promise.all([
            this.studentSkillsService.listCatalog(),
            this.studentSkillsService.findByStudent(user.id),
        ]);
        return { catalog, selectedIds: links.map(({ skillId }) => skillId) };
    }

    @Put('me/skills/:skillId')
    @HttpCode(HttpStatus.NO_CONTENT)
    async selectMySkill(
        @CurrentUser() user: User,
        @Param('skillId', ParseIntPipe) skillId: number,
    ) {
        await this.sequelize.transaction((transaction) =>
            this.studentSkillsService.selectSkill(user.id, skillId, transaction),
        );
    }

    @Delete('me/skills/:skillId')
    @HttpCode(HttpStatus.NO_CONTENT)
    async deleteMySkill(
        @CurrentUser() user: User,
        @Param('skillId', ParseIntPipe) skillId: number,
    ) {
        await this.studentSkillsService.delete(user.id, skillId);
    }

    @Post(':studentId/skills')
    @UseGuards(StudentOwnerGuard)
    async addStudentSkill(
        @Param('studentId') studentId: number,
        @Body({ schema: studentSkillCreateSchema }) data: StudentSkillCreateDto,
    ) {
        return this.studentSkillsService.create({
            studentId,
            skillId: data.skillId,
        });
    }

    @Delete('/:studentId/skills/:skillId')
    @UseGuards(StudentOwnerGuard)
    async deleteStudentSkill(
        @Param('studentId') studentId: number,
        @Param('skillId') skillId: number,
    ) {
        return this.studentSkillsService.delete(studentId, skillId);
    }

    @Post('verify/identity')
    @UseInterceptors(
        FilesInterceptor('files', 3, {
            limits: {
                fields: 0,
                fileSize: 5 * 1024 * 1024,
            },
        }),
    )
    async verifyIdentity(
        @CurrentUser() student: User,
        @UploadedFiles() files: Express.Multer.File[] | undefined,
    ): Promise<{ verificationId: number; status: 'PENDING'; message: null }> {
        if (!files || files.length < 2 || files.length > 3) {
            throw new BadRequestException(
                'Envoyez le recto et le verso de la pièce d’identité. Le certificat PDF est facultatif.',
            );
        }

        const documents = await Promise.all(
            files.map(async (file) => {
                await this.fileManagerService.verifyFileFormat(file);
                const fileExtension = extname(file.originalname)
                    .slice(1)
                    .toLowerCase();
                switch (fileExtension) {
                    case 'pdf':
                        return {
                            file,
                            fileExtension,
                            documentType: 'SCHOOL_CERTIFICATE' as const,
                        };
                    case 'jpg':
                    case 'jpeg':
                    case 'png':
                        return {
                            file,
                            fileExtension,
                            documentType: 'IDENTITY_DOCUMENT' as const,
                        };
                    default:
                        throw new BadRequestException(
                            'Extension non autorisée',
                        );
                }
            }),
        );
        const identityCount = documents.filter(({ documentType }) => documentType === 'IDENTITY_DOCUMENT').length;
        if (identityCount !== 2) {
            throw new BadRequestException(
                'Deux images sont requises pour le recto et le verso de la pièce d’identité.',
            );
        }

        // store dans le bucket si les deux ou trois fichiers sont correctes
        let verificationId: number;
        const uploaded: string[] = [];
        try {
            for (const { file } of documents) {
                uploaded.push(await this.storage.uploadFile(file));
            }
            verificationId = await this.sequelize.transaction(
                async (transaction) => {
                    const verification = await this.verificationsRepository.create(
                        { userId: student.id, status: 'PENDING' },
                        transaction,
                    );
                    for (const [
                        index,
                        { fileExtension, documentType },
                    ] of documents.entries()) {
                        await this.verificationDocuments.create(
                            {
                                verificationId: verification.id,
                                documentType,
                                objectKey: uploaded[index],
                                fileExtension,
                            },
                            transaction,
                        );
                    }
                    return verification.id;
                },
            );
        } catch {
            const cleanup = await Promise.allSettled(
                uploaded.map((key) => this.storage.deleteFile(key)),
            );
            if (cleanup.some(({ status }) => status === 'rejected')) {
                this.logger.error(
                    'Échec du nettoyage S3 après le dépôt des pièces étudiantes',
                );
            }
            throw new InternalServerErrorException(
                'Impossible d\'enregistrer la demande de vérification',
            );
        }

        await this.queue.add(VERIFY_IDENTITY_QUEUE, { verificationId });

        return { verificationId, status: 'PENDING', message: null };
    }
}
