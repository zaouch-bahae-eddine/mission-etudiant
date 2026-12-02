import { Job } from 'bullmq';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { VerifyStudentIdentityService } from '../verify-student-identity.service.js';
import { InternalServerErrorException } from '@nestjs/common';
import { StudentVerificationRepository } from '../student-verification.repository.js';
import { VERIFY_IDENTITY_QUEUE } from '../student-verification.module.js';

// Scribe has process-wide OCR state and is terminated after each read.
@Processor(VERIFY_IDENTITY_QUEUE, { concurrency: 5 })
export class VerifyIdentityWorker extends WorkerHost {
    constructor(
        private readonly verificationService: VerifyStudentIdentityService,
        private readonly studentVerificationsRepository: StudentVerificationRepository,
    ) {
        super();
    }

    async process(job: Job) {
        const { verificationId } = job.data;

        // lance un VerifyStudentIdentity
        let processingFailed = false;
        try {
            await this.verificationService.verify(verificationId);
        } catch {
            processingFailed = true;
            // looger service: loog error of the worker
        }

        // return un object des success; si non le message erreur
        const verification =
            await this.studentVerificationsRepository.findById(verificationId);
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
