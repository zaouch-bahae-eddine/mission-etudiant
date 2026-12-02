import { getQueueToken } from '@nestjs/bullmq';
import { getConnectionToken } from '@nestjs/sequelize';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Transaction } from 'sequelize';
import { vi } from 'vitest';
import { AppModule } from '../../../app.module.js';
import { FileManagerService } from '../../../file/file-manager.service.js';
import { s3ManagerService } from '../../../s3/s3-manager.service.js';
import { UserRole } from '../../../users/enums/user-role.enum.js';
import { type User } from '../../../users/user.model.js';
import { StudentController } from '../../student.controller.js';
import { VERIFY_IDENTITY_QUEUE } from '../student-verification.module.js';
import { StudentVerificationRepository } from '../student-verification.repository.js';
import { VerificationDocumentRepository } from '../verification-document.repository.js';
import { VerifyIdentityWorker } from '../workers/verify-identity.worker.js';

describe(VERIFY_IDENTITY_QUEUE, () => {
    const verificationId = 42;
    const student = { id: 8, role: UserRole.STUDENT } as User;
    const files = ['identity.png', 'certificate.pdf'].map(
        (originalname) => ({ originalname }) as Express.Multer.File,
    );
    const transaction = {} as Transaction;
    const commit = vi.fn();
    const add = vi.fn();
    const createDocument = vi.fn();
    let module: TestingModule;

    beforeAll(async () => {
        module = await Test.createTestingModule({ imports: [AppModule] })
            .overrideProvider(getConnectionToken())
            .useValue({
                async transaction(run: (tx: Transaction) => Promise<number>) {
                    const id = await run(transaction);
                    commit();
                    return id;
                },
                close: async () => {},
            })
            .overrideProvider(getQueueToken(VERIFY_IDENTITY_QUEUE))
            .useValue({ add })
            .overrideProvider(FileManagerService)
            .useValue({ verifyFileFormat: vi.fn() })
            .overrideProvider(s3ManagerService)
            .useValue({
                uploadFile: (file: Express.Multer.File) => file.originalname,
                deleteFile: vi.fn(),
            })
            .overrideProvider(StudentVerificationRepository)
            .useValue({
                create: vi.fn().mockResolvedValue({ id: verificationId }),
            })
            .overrideProvider(VerificationDocumentRepository)
            .useValue({ create: createDocument })
            .compile();
    });

    afterAll(async () => {
        await module?.close();
    });

    it('publishes the request ID after the transaction commits', async () => {
        const controller = module.get(StudentController);
        const result = await controller.verifyIdentity(student, files);

        expect(createDocument).toHaveBeenCalledTimes(2);
        expect(createDocument).toHaveBeenCalledBefore(commit);
        expect(commit).toHaveBeenCalledBefore(add);
        expect(add).toHaveBeenCalledExactlyOnceWith(VERIFY_IDENTITY_QUEUE, {
            verificationId,
        });
        expect(result).toEqual({
            verificationId,
            status: 'PENDING',
            message: null,
        });
    });

    it('does not register the consumer in the API process', () => {
        expect(() => module.get(VerifyIdentityWorker)).toThrow();
    });
});
