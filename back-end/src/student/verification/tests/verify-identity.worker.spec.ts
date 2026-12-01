import { HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type Job } from 'bullmq';
import { vi } from 'vitest';
import { type StudentVerification } from '../student-verification.model.js';
import { VERIFY_IDENTITY_QUEUE } from '../student-verification.module.js';
import { StudentVerificationRepository } from '../student-verification.repository.js';
import { VerifyStudentIdentityService } from '../verify-student-identity.service.js';
import { VerifyIdentityWorker } from '../workers/verify-identity.worker.js';

describe(VerifyIdentityWorker.name, () => {
    const verificationId = 42;
    const job = { name: VERIFY_IDENTITY_QUEUE, data: { verificationId } } as Job;
    const verify = vi.fn<VerifyStudentIdentityService['verify']>();
    const findById =
        vi.fn<
            (
                id: number,
            ) => Promise<Pick<
                StudentVerification,
                'status' | 'decisionReason'
            > | null>
        >();
    let worker: VerifyIdentityWorker;

    beforeAll(async () => {
        const module = await Test.createTestingModule({
            providers: [
                VerifyIdentityWorker,
                { provide: VerifyStudentIdentityService, useValue: { verify } },
                {
                    provide: StudentVerificationRepository,
                    useValue: { findById },
                },
            ],
        }).compile();
        worker = module.get(VerifyIdentityWorker);
    });

    beforeEach(() => {
        verify.mockReset();
        findById.mockReset();
    });

    it('processes the queued ID before reading the saved decision', async () => {
        verify.mockResolvedValue('VERIFIED');
        findById.mockResolvedValue({
            status: 'VERIFIED',
            decisionReason: null,
        });

        await expect(worker.process(job)).resolves.toEqual({
            verificationId,
            status: 'VERIFIED',
            success: true,
            message: null,
        });
        expect(verify).toHaveBeenCalledExactlyOnceWith(verificationId);
        expect(findById).toHaveBeenCalledExactlyOnceWith(verificationId);
        expect(verify).toHaveBeenCalledBefore(findById);
    });

    it.each([
        ['MANUAL_REVIEW', 'Vérification manuelle requise'],
        ['REJECTED', 'Document expiré'],
    ] as const)(
        'returns the saved decision for %s',
        async (status, decisionReason) => {
            verify.mockResolvedValue(status);
            findById.mockResolvedValue({ status, decisionReason });

            await expect(worker.process(job)).resolves.toEqual({
                verificationId,
                status,
                success: false,
                message: decisionReason,
            });
        },
    );

    it('reports an interrupted job when there is no saved reason', async () => {
        verify.mockRejectedValue(new Error('OCR unavailable'));
        findById.mockResolvedValue({
            status: 'PROCESSING',
            decisionReason: null,
        });

        await expect(worker.process(job)).resolves.toEqual({
            verificationId,
            status: 'PROCESSING',
            success: false,
            message: 'Le traitement de la demande a été interrompu',
        });
    });

    it('fails the job when the verification no longer exists', async () => {
        verify.mockResolvedValue(null);
        findById.mockResolvedValue(null);

        await expect(worker.process(job)).rejects.toMatchObject({
            status: HttpStatus.INTERNAL_SERVER_ERROR,
            message: 'Demande de vérification introuvable',
        });
    });
});
