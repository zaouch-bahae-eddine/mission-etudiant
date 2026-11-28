import {
    BadRequestException,
    Body,
    Controller,
    Delete,
    ForbiddenException,
    InternalServerErrorException,
    Logger,
    Param,
    Patch,
    Post,
    UnauthorizedException,
    UploadedFiles,
    UseGuards,
    UseInterceptors,
} from '@nestjs/common';
import { StudentProfileService } from './profile/student-profile.service.js';
import { StudentAvailabilityService } from './availability/student-availability.service.js';
import { StudentSkillService } from './student-skills/student-skill.service.js';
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
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/jwtAuth.guard.js';
import { UserRole } from '../users/enums/user-role.enum.js';
import { type User } from '../users/user.model.js';
import { s3ManagerService } from '../s3/s3-manager.service.js';
import { StudentVerificationRepository } from './verification/student-verification.repository.js';
import { VerificationDocumentRepository } from './verification/verification-document.repository.js';
import { VerifyStudentIdentity } from './verification/verify-student-identity.service.js';
import { type VerificationStatus } from './verification/student-verification.model.js';

@Controller('students/')
export class StudentController {
    private readonly logger = new Logger(StudentController.name);

    constructor(
        private readonly profileService: StudentProfileService,
        private readonly availabilityService: StudentAvailabilityService,
        private readonly studentSkillsService: StudentSkillService,
        private readonly fileManagerService: FileManagerService,
        private readonly storage: s3ManagerService,
        private readonly verifications: StudentVerificationRepository,
        private readonly verificationDocuments: VerificationDocumentRepository,
        private readonly identityVerifier: VerifyStudentIdentity,
        private readonly sequelize: Sequelize,
    ) {}

    @Patch(':id/profile')
    async updateProfile(
        @Param('id') userId: number,
        @Body({ schema: studentProfileUpdateSchema })
        data: StudentProfileUpdateDto,
    ) {
        return await this.profileService.updateStudentProfile(userId, data);
    }

    @Patch(':studentId/availability')
    async updateAvailability(
        @Param('studentId') studentId: number,
        @Body({ schema: studentAvailabilityRegistrationSchema })
        data: StudentAvailabilityRegistrationDto,
    ) {
        return this.availabilityService.updateForStudent(studentId, data);
    }

    @Post(':studentId/skills')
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
    async deleteStudentSkill(
        @Param('studentId') studentId: number,
        @Param('skillId') skillId: number,
    ) {
        return this.studentSkillsService.delete(studentId, skillId);
    }

    @Post('verify/identity')
    @UseGuards(JwtAuthGuard)
    @Roles([UserRole.STUDENT])
    @UseInterceptors(
        FilesInterceptor('files', 3, {
            limits: {
                fields: 0,
                fileSize: 5 * 1024 * 1024,
            },
        }),
    )
    async verifyIdentity(
        @CurrentUser() student: User | null,
        @UploadedFiles() files: Express.Multer.File[] | undefined,
    ): Promise<{
        verificationId: number;
        status: VerificationStatus;
        success: boolean;
        message: string | null;
    }> {
        if (!student) throw new UnauthorizedException();
        if (student.role !== UserRole.STUDENT) throw new ForbiddenException();
        if (!files || files.length < 2 || files.length > 3) {
            throw new BadRequestException(
                'Envoyez une ou deux images et un certificat PDF',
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
        if (
            documents.filter(
                ({ documentType }) => documentType === 'SCHOOL_CERTIFICATE',
            ).length !== 1
        ) {
            throw new BadRequestException(
                'Un seul certificat de scolarité PDF est requis',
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
                    const verification = await this.verifications.create(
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
                'Impossible d’enregistrer la demande de vérification',
            );
        }

        // lance un VerifyStudentIdentity
        let processingFailed = false;
        try {
            await this.identityVerifier.verify(verificationId);
        } catch {
            processingFailed = true;
            this.logger.error(
                `Échec du traitement de la demande de vérification ${verificationId}`,
            );
        }

        // return un object des success; si non le message erreur
        const verification = await this.verifications.findById(verificationId);
        if (!verification)
            throw new InternalServerErrorException(
                'Demande de vérification introuvable',
            );
        return {
            verificationId,
            status: verification.status,
            success: verification.status === 'VERIFIED',
            message:
                verification.decisionReason ??
                (processingFailed && verification.status !== 'VERIFIED'
                    ? 'Le traitement de la demande a été interrompu'
                    : null),
        };
    }
}
