import { HttpStatus, type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { readFile } from 'node:fs/promises';
import scribe from 'scribe.js-ocr';
import request from 'supertest';
import { vi } from 'vitest';
import { s3ManagerService } from '../../../s3/s3-manager.service.js';
import { getTestingModule } from '../../../test/setup.js';
import { UserRole } from '../../../users/enums/user-role.enum.js';
import { UserSpecHelper } from '../../../users/tests/user-spec-helper.js';
import { type User } from '../../../users/user.model.js';
import { UsersService } from '../../../users/users.service.js';
import { StudentVerification } from '../student-verification.model.js';
import { VerificationDocument } from '../verification-document.model.js';
import { VerificationDocumentRepository } from '../verification-document.repository.js';

describe('StudentController verification (HTTP)', () => {
    const path = '/students/verify/identity';
    const identityName = 'LeJobEtudiant_SPECIMEN_MRZ_TD1.png';
    const certificateName = 'Certificat_scolarite_LeJobEtudiant_SPECIMEN.pdf';
    const ocrDataDirectory = process.env.VERIFICATION_OCR_DATA_DIR;
    const storedFiles = new Map<string, Buffer>();
    let app: INestApplication;
    let jwt: JwtService;
    let userHelper: UserSpecHelper;
    let usersService: UsersService;
    let documents: VerificationDocumentRepository;
    let storage: s3ManagerService;
    let student: User | undefined;
    let identity: Buffer;
    let certificate: Buffer;

    beforeAll(async () => {
        const module = getTestingModule();
        userHelper = new UserSpecHelper();
        usersService = module.get(UsersService);
        jwt = module.get(JwtService);
        documents = module.get(VerificationDocumentRepository);
        storage = module.get(s3ManagerService);
        [identity, certificate] = await Promise.all([
            readFile(new URL(identityName, import.meta.url)),
            readFile(new URL(certificateName, import.meta.url)),
        ]);
        app = module.createNestApplication();
        await app.init();
    });

    beforeEach(async () => {
        vi.stubEnv('STUDENT_MRZ_ENABLED', 'true');
        student = await userHelper.createUserSpec({
            firstName: 'Bahae Eddine',
            lastName: 'Zaouch',
        });
        vi.spyOn(storage, 'uploadFile').mockImplementation(async (file) => {
            storedFiles.set(file.originalname, file.buffer);
            return file.originalname;
        });
        vi.spyOn(storage, 'downloadFile').mockImplementation(async (key) => {
            const bytes = storedFiles.get(key);
            if (!bytes) throw new Error('Missing uploaded document');
            return Uint8Array.from(bytes).buffer;
        });
        vi.spyOn(storage, 'deleteFile').mockImplementation(async (key) => {
            storedFiles.delete(key);
        });
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
        storedFiles.clear();
        if (!student) return;

        const where = { userId: student.id };
        const verifications = await StudentVerification.findAll({ where });
        await VerificationDocument.destroy({
            where: { verificationId: verifications.map(({ id }) => id) },
        });
        await StudentVerification.destroy({ where });
        await usersService.delete(student.id);
        student = undefined;
    });

    function submit(role = UserRole.STUDENT) {
        const token = jwt.sign({ sub: student?.id, role });
        return request(app.getHttpServer())
            .post(path)
            .set('Authorization', 'Bearer ' + token);
    }

    function submitSpecimens() {
        return submit()
            .attach('files', identity, identityName)
            .attach('files', certificate, certificateName);
    }

    async function expectStoredDecision(
        verificationId: number,
        status: string,
        deleted: boolean,
    ) {
        const verification = await StudentVerification.findByPk(verificationId);
        expect(verification).toMatchObject({
            userId: String(student?.id),
            status,
            attempts: 1,
            processedAt: expect.any(Date),
        });
        const rows = await VerificationDocument.findAll({
            where: { verificationId },
            order: [['id', 'ASC']],
        });
        expect(rows).toMatchObject([
            { documentType: 'IDENTITY_DOCUMENT', fileExtension: 'png' },
            { documentType: 'SCHOOL_CERTIFICATE', fileExtension: 'pdf' },
        ]);
        for (const { deletedAt, objectKey } of rows) {
            expect(deletedAt).toEqual(deleted ? expect.any(Date) : null);
            expect(storedFiles.has(objectKey)).toBe(!deleted);
        }
    }

    it('keeps the documents for manual review when MRZ is disabled', async () => {
        vi.stubEnv('STUDENT_MRZ_ENABLED', undefined);

        const { body } = await submitSpecimens().expect(HttpStatus.CREATED);

        expect(body).toMatchObject({ status: 'MANUAL_REVIEW', success: false });
        expect(storage.downloadFile).not.toHaveBeenCalled();
        await expectStoredDecision(body.verificationId, 'MANUAL_REVIEW', false);
    });

    function mockRecognition(lastName = 'ZAOUCH') {
        // Valid TD3 checksums keep the real MRZ parser in the test.
        const checkDigit = (value: string) =>
            [...value].reduce(
                (sum, char, index) =>
                    sum +
                    (char === '<' ? 0 : parseInt(char, 36)) *
                        [7, 3, 1][index % 3],
                0,
            ) % 10;
        const expiry =
            String(new Date().getUTCFullYear() + 2).slice(-2) + '1231';
        const row =
            'L898902C36FRA7408122F' +
            expiry +
            checkDigit(expiry) +
            'ZE184226B<<<<<1';
        const mrz = [
            'P<FRAZAOUCH<<BAHAE<EDDINE'.padEnd(44, '<'),
            row +
                checkDigit(
                    row.slice(0, 10) + row.slice(13, 20) + row.slice(21, 43),
                ),
        ].join('\n');
        return vi
            .spyOn(scribe, 'openDocument')
            .mockImplementation(async (input) => ({
                recognize: async () => {},
                exportData: async () =>
                    'imageFiles' in input
                        ? mrz
                        : [
                              'Certificat de scolarité',
                              'Établissement : LeJobEtudiant',
                              'Prénom : Bahae Eddine',
                              'Nom : ' + lastName,
                              'Date du certificat : ' +
                                  new Date().toISOString().slice(0, 10),
                          ].join('\n'),
                close: async () => {},
            }));
    }

    it('returns 401 without a student access token', async () => {
        await request(app.getHttpServer())
            .post(path)
            .expect(HttpStatus.UNAUTHORIZED);
        await submit(UserRole.CLIENT).expect(HttpStatus.UNAUTHORIZED);
    });

    it('returns 400 when a document is missing or its contents do not match its extension', async () => {
        await submit()
            .attach('files', identity, identityName)
            .expect(HttpStatus.BAD_REQUEST);
        await submit()
            .attach('files', certificate, 'identity.png')
            .attach('files', certificate, certificateName)
            .expect(HttpStatus.BAD_REQUEST);

        expect(storedFiles.size).toBe(0);
        expect(
            await StudentVerification.count({ where: { userId: student?.id } }),
        ).toBe(0);
    });

    it('verifies matching documents and removes the uploaded files', async () => {
        const recognize = mockRecognition();
        const { body } = await submitSpecimens().expect(HttpStatus.CREATED);

        expect(body).toEqual({
            verificationId: expect.any(Number),
            status: 'VERIFIED',
            success: true,
            message: null,
        });
        expect(recognize).toHaveBeenNthCalledWith(1, {
            imageFiles: [Uint8Array.from(identity).buffer],
        });
        expect(recognize).toHaveBeenNthCalledWith(2, {
            pdfFiles: [Uint8Array.from(certificate).buffer],
        });
        await expectStoredDecision(body.verificationId, 'VERIFIED', true);
    });

    it('retains documents that require manual review', async () => {
        mockRecognition('MARTIN');
        const { body } = await submitSpecimens().expect(HttpStatus.CREATED);

        expect(body).toMatchObject({ status: 'MANUAL_REVIEW', success: false });
        await expectStoredDecision(body.verificationId, 'MANUAL_REVIEW', false);
    });

    it('retains documents when OCR fails', async () => {
        vi.spyOn(scribe, 'openDocument').mockRejectedValueOnce(
            new Error('OCR unavailable'),
        );
        const { body } = await submitSpecimens().expect(HttpStatus.CREATED);

        expect(body).toMatchObject({
            status: 'TECHNICAL_ERROR',
            success: false,
        });
        await expectStoredDecision(
            body.verificationId,
            'TECHNICAL_ERROR',
            false,
        );
    });

    it('rolls back the request and removes uploaded files when saving documents fails', async () => {
        vi.spyOn(documents, 'create').mockRejectedValueOnce(
            new Error('Write unavailable'),
        );
        await submitSpecimens().expect(HttpStatus.INTERNAL_SERVER_ERROR);

        expect(storedFiles.size).toBe(0);
        expect(
            await StudentVerification.count({ where: { userId: student?.id } }),
        ).toBe(0);
    });

    // Optional local directory containing eng.traineddata and fra.traineddata.
    it.skipIf(!ocrDataDirectory)(
        'reads the PDF and rejects the specimen MRZ with real OCR',
        async () => {
            const originalDirectory = process.cwd();
            process.chdir(ocrDataDirectory!);
            try {
                const pdf = await scribe.openDocument({
                    pdfFiles: [Uint8Array.from(certificate).buffer],
                });
                try {
                    await pdf.recognize({
                        langs: ['fra', 'eng'],
                        ocrPages: 'all',
                        usePDFText: {
                            native: { main: false, supp: false },
                            ocr: { main: false, supp: false },
                        },
                    });
                    expect(await pdf.exportData('txt')).toMatch(
                        /certificat de scolarit/i,
                    );
                } finally {
                    await pdf.close();
                }
                const { body } = await submitSpecimens().expect(
                    HttpStatus.CREATED,
                );
                expect(body).toMatchObject({
                    status: 'REJECTED',
                    success: false,
                    message: expect.stringContaining('MRZ'),
                });
                await expectStoredDecision(
                    body.verificationId,
                    'REJECTED',
                    true,
                );
            } finally {
                try {
                    await scribe.terminate();
                } finally {
                    process.chdir(originalDirectory);
                }
            }
        },
        60_000,
    );
});
