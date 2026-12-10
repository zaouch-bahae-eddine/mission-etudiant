import { HttpStatus, type INestApplication } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { type Job } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import request from 'supertest';
import { vi } from 'vitest';
import { s3ManagerService } from '../../../s3/s3-manager.service.js';
import { AppModule } from '../../../app.module.js';
import { type User } from '../../../users/user.model.js';
import { UsersService } from '../../../users/users.service.js';
import { StudentProfileService } from '../../profile/student-profile.service.js';
import { StudentVerification } from '../student-verification.model.js';
import { VERIFY_IDENTITY_QUEUE } from '../student-verification.module.js';
import { StudentVerificationRepository } from '../student-verification.repository.js';
import { VerificationDocument } from '../verification-document.model.js';
import { VerificationDocumentRepository } from '../verification-document.repository.js';
import { VerifyStudentIdentityService } from '../verify-student-identity.service.js';
import { VerifyIdentityWorker } from '../workers/verify-identity.worker.js';

describe('StudentController verification (HTTP)', () => {
    const path = '/students/verify/identity';
    const identityName = 'LeJobEtudiant_SPECIMEN_MRZ_TD1.png';
    const certificateName = 'Certificat_scolarite_LeJobEtudiant_SPECIMEN.pdf';
    const currentYear = new Date().getUTCFullYear();
    const liveOcrUrl = process.env.VERIFICATION_TEST_OCR_API_URL;
    const storedFiles = new Map<string, Buffer>();
    let app: INestApplication;
    let jwt: JwtService;
    let usersService: UsersService;
    let documents: VerificationDocumentRepository;
    let storage: s3ManagerService;
    let student: User | undefined;
    let identity: Buffer;
    let certificate: Buffer;
    let worker: VerifyIdentityWorker;
    const add =
        vi.fn<
            (name: string, data: { verificationId: number }) => Promise<void>
        >();

    beforeAll(async () => {
        const module = await Test.createTestingModule({ imports: [AppModule] })
            .overrideProvider(getQueueToken(VERIFY_IDENTITY_QUEUE))
            .useValue({ name: VERIFY_IDENTITY_QUEUE, add })
            .compile();
        usersService = module.get(UsersService);
        jwt = module.get(JwtService);
        documents = module.get(VerificationDocumentRepository);
        storage = module.get(s3ManagerService);
        const verifications = module.get(StudentVerificationRepository);
        const service = new VerifyStudentIdentityService(
            verifications,
            documents,
            storage,
            usersService,
            module.get(ConfigService),
        );
        worker = new VerifyIdentityWorker(service, verifications);
        [identity, certificate] = await Promise.all([
            readFile(new URL(identityName, import.meta.url)),
            readFile(new URL(certificateName, import.meta.url)),
        ]);
        app = module.createNestApplication();
        await app.init();
    });

    afterAll(async () => {
        await app?.close();
    });

    beforeEach(async () => {
        add.mockReset();
        add.mockResolvedValue(undefined);
        vi.stubEnv('OCR_API_URL', 'http://ocr-api:8001/');
        student = await usersService.create({
            firstName: 'Bahae Eddine',
            lastName: 'Zaouch',
            email: `${randomUUID()}@example.test`,
            password: randomUUID(),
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

    function submit() {
        const token = jwt.sign({ sub: student?.id, type: 'access' });
        return request(app.getHttpServer())
            .post(path)
            .set('Authorization', 'Bearer ' + token);
    }

    function submitSpecimens() {
        return submitIdentity()
            .attach('files', certificate, certificateName);
    }

    function submitIdentity() {
        return submit()
            .attach('files', identity, identityName)
            .attach('files', identity, 'verso.png');
    }

    async function processSubmittedJob(verificationId: number) {
        expect(add).toHaveBeenCalledExactlyOnceWith(VERIFY_IDENTITY_QUEUE, {
            verificationId,
        });
        const [name, data] = add.mock.calls[0];
        return worker.process({ name, data } as Job);
    }

    it('creates and updates the authenticated student profile', async () => {
        const userId = student?.id;
        if (!userId) throw new Error('Missing test user');

        const token = jwt.sign({ sub: userId, type: 'access' });
        const profilePath = '/students/me/profile';
        const save = () =>
            request(app.getHttpServer())
                .patch(profilePath)
                .set('Authorization', 'Bearer ' + token);

        const before = await request(app.getHttpServer())
            .get(profilePath)
            .set('Authorization', 'Bearer ' + token)
            .expect(HttpStatus.OK);
        expect(before.body).toEqual({ profile: null, studentVerification: null });

        const created = await save()
            .send({ university: 'Université', hasVehicle: false })
            .expect(HttpStatus.OK);
        expect(created.body.profile).toMatchObject({
            userId,
            university: 'Université',
            hasVehicle: false,
            isAvailable: true,
        });

        const updated = await save()
            .send({ travel_radius_km: 0, university: null })
            .expect(HttpStatus.OK);
        expect(updated.body.profile).toMatchObject({
            userId,
            university: null,
            hasVehicle: false,
            travel_radius_km: 0,
        });
    });

    it('returns the latest verification status inside the authenticated profile', async () => {
        const userId = student?.id;
        if (!userId) throw new Error('Missing test user');

        const token = jwt.sign({ sub: userId, type: 'access' });
        const getProfile = () =>
            request(app.getHttpServer())
                .get('/students/me/profile')
                .set('Authorization', 'Bearer ' + token)
                .expect(HttpStatus.OK);

        expect((await getProfile()).body).toMatchObject({
            profile: null,
            studentVerification: null,
        });

        const verifications = app.get(StudentVerificationRepository);
        await verifications.create({ userId, status: 'REJECTED' });
        expect((await getProfile()).body).toEqual({
            profile: null,
            studentVerification: 'REJECTED',
        });

        await app.get(StudentProfileService).create({ userId });
        const { body } = await submitSpecimens().expect(HttpStatus.CREATED);
        expect((await getProfile()).body).toMatchObject({
            profile: { userId, studentVerification: 'PENDING' },
        });

        mockRecognition();
        await processSubmittedJob(body.verificationId);
        expect((await getProfile()).body).toMatchObject({
            profile: { userId, studentVerification: 'VERIFIED' },
        });
    });

    it('queues the verification after committing the request and its documents', async () => {
        add.mockImplementationOnce(async (_name, { verificationId }) => {
            expect(
                await StudentVerification.findByPk(verificationId),
            ).toMatchObject({
                status: 'PENDING',
                attempts: 0,
            });
            expect(
                await VerificationDocument.count({ where: { verificationId } }),
            ).toBe(3);
        });

        const { body } = await submitSpecimens().expect(HttpStatus.CREATED);

        expect(body).toEqual({
            verificationId: expect.any(Number),
            status: 'PENDING',
            message: null,
        });
        expect(add).toHaveBeenCalledExactlyOnceWith(VERIFY_IDENTITY_QUEUE, {
            verificationId: body.verificationId,
        });
        expect(storage.downloadFile).not.toHaveBeenCalled();
    });

    async function expectStoredDecision(
        verificationId: number,
        status: string,
        deleted: boolean,
        hasCertificate = true,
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
            { documentType: 'IDENTITY_DOCUMENT', fileExtension: 'png' },
            ...(hasCertificate ? [{ documentType: 'SCHOOL_CERTIFICATE', fileExtension: 'pdf' }] : []),
        ]);
        for (const { deletedAt, objectKey } of rows) {
            expect(deletedAt).toEqual(deleted ? expect.any(Date) : null);
            expect(storedFiles.has(objectKey)).toBe(!deleted);
        }
    }

    it.each([
        ['missing OCR fields', {}],
        [
            'a missing MRZ',
            { first_name: 'Bahae Eddine', last_name: 'Zaouch', mrz_lines: [] },
        ],
        [
            'an unreadable MRZ',
            {
                first_name: 'Bahae Eddine',
                last_name: 'Zaouch',
                date_of_birth: '12/08/1974',
                expiration_date: '31/12/2030',
                document_number: 'L898902C3',
                mrz_lines: ['unreadable'],
            },
        ],
    ])(
        'keeps the documents for manual review with %s',
        async (_label, result) => {
            const recognize = vi
                .spyOn(globalThis, 'fetch')
                .mockImplementation(async () => Response.json(result));
            const { body } = await submitSpecimens().expect(HttpStatus.CREATED);

            expect(
                await processSubmittedJob(body.verificationId),
            ).toMatchObject({
                status: 'MANUAL_REVIEW',
                success: false,
            });
            expect(recognize).toHaveBeenCalledTimes(2);
            await expectStoredDecision(
                body.verificationId,
                'MANUAL_REVIEW',
                false,
            );
        },
    );

    function mockRecognition(
        lastName = 'ZAOUCH',
        date = new Date().toISOString().slice(0, 10),
        firstImage?: Response,
        certificateFields: Record<string, unknown> = {},
    ) {
        // Valid TD3 checksums keep the real MRZ parser in the test.
        const checkDigit = (value: string) =>
            [...value].reduce(
                (sum, char, index) =>
                    sum +
                    (char === '<' ? 0 : parseInt(char, 36)) *
                        [7, 3, 1][index % 3],
                0,
            ) % 10;
        const expiry = String(currentYear + 2).slice(-2) + '1231';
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
        ];
        const recognize = vi.spyOn(globalThis, 'fetch');
        recognize.mockResolvedValueOnce(firstImage ?? Response.json({}));
        return recognize
            .mockResolvedValueOnce(
                Response.json({
                    first_name: firstImage ? ' ' : 'Bahae Eddine',
                    last_name: 'Zaouch',
                    date_of_birth: '12/08/1974',
                    expiration_date: expiry,
                    document_number: 'L898902C3',
                    nationality: 'FRA',
                    sex: 'F',
                    mrz_lines: mrz,
                }),
            )
            .mockResolvedValueOnce(
                Response.json({
                    first_name: 'Baháe Eddine',
                    last_name: lastName,
                    university: 'Université de Lille',
                    academic_year: `${currentYear}-${currentYear + 1}`,
                    document_date: date,
                    study_level: 'L2',
                    ...certificateFields,
                }),
            );
    }

    it('returns 401 without an access token', async () => {
        await request(app.getHttpServer())
            .post(path)
            .expect(HttpStatus.UNAUTHORIZED);
    });

    it('returns 400 when a document is missing or its contents do not match its extension', async () => {
        await submit()
            .attach('files', identity, identityName)
            .expect(HttpStatus.BAD_REQUEST);
        await submit()
            .attach('files', identity, identityName)
            .attach('files', certificate, certificateName)
            .expect(HttpStatus.BAD_REQUEST);
        await submitIdentity()
            .attach('files', identity, 'extra.png')
            .expect(HttpStatus.BAD_REQUEST);
        await submit()
            .attach('files', certificate, 'identity.png')
            .attach('files', certificate, certificateName)
            .expect(HttpStatus.BAD_REQUEST);

        expect(storedFiles.size).toBe(0);
        expect(add).not.toHaveBeenCalled();
        expect(
            await StudentVerification.count({ where: { userId: student?.id } }),
        ).toBe(0);
    });

    it('verifies matching documents and removes the uploaded files', async () => {
        const recognize = mockRecognition();
        const { body } = await submitSpecimens().expect(HttpStatus.CREATED);

        expect(await processSubmittedJob(body.verificationId)).toEqual({
            verificationId: body.verificationId,
            status: 'VERIFIED',
            success: true,
            message: null,
        });
        expect(recognize).toHaveBeenCalledTimes(3);
        for (const [index, type, name, bytes] of [
            [0, 'image/png', 'document.png', identity],
            [1, 'image/png', 'document.png', identity],
            [2, 'application/pdf', 'document.pdf', certificate],
        ] as const) {
            const [url, options] = recognize.mock.calls[index];
            expect(url).toBe(
                index < 2
                    ? 'http://ocr-api:8001/ocr/identity-card'
                    : 'http://ocr-api:8001/ocr/school-enrollment-certificate',
            );
            expect(options?.method).toBe('POST');
            const file = (options?.body as FormData).get('file') as File;
            expect(file.name).toBe(name);
            expect(file.type).toBe(type);
            expect(Buffer.from(await file.arrayBuffer())).toEqual(bytes);
        }
        await expectStoredDecision(body.verificationId, 'VERIFIED', true);
    });

    it('verifies the account from two identity images without reading a certificate', async () => {
        const recognize = mockRecognition();
        const { body } = await submitIdentity().expect(HttpStatus.CREATED);
        expect(await processSubmittedJob(body.verificationId)).toMatchObject({ status: 'VERIFIED', success: true });
        expect(recognize).toHaveBeenCalledTimes(2);
        expect(recognize.mock.calls.every(([url]) => String(url).endsWith('/ocr/identity-card'))).toBe(true);
        await expectStoredDecision(body.verificationId, 'VERIFIED', true, false);
    });

    it('retains the images when the account name does not match the identity document', async () => {
        await student?.update({ lastName: 'Martin' });
        mockRecognition();
        const { body } = await submitIdentity().expect(HttpStatus.CREATED);
        expect(await processSubmittedJob(body.verificationId)).toMatchObject({ status: 'MANUAL_REVIEW', success: false });
        await expectStoredDecision(body.verificationId, 'MANUAL_REVIEW', false, false);
    });

    it('retains documents that require manual review', async () => {
        mockRecognition('MARTIN');
        const { body } = await submitSpecimens().expect(HttpStatus.CREATED);

        expect(await processSubmittedJob(body.verificationId)).toMatchObject({
            status: 'MANUAL_REVIEW',
            success: false,
        });
        await expectStoredDecision(body.verificationId, 'MANUAL_REVIEW', false);
    });

    it.each([
        ['a missing first name', { first_name: null }],
        ['a partial last name', { last_name: 'Zaouch Martin' }],
        ['a missing institution', { university: null }],
        ['a blank study level', { study_level: ' ' }],
        ['a missing academic year', { academic_year: null }],
        [
            'a nonconsecutive academic year',
            { academic_year: `${currentYear}-${currentYear + 2}` },
        ],
        [
            'an academic year inconsistent with the issue date',
            { academic_year: '2000-2001' },
        ],
    ] as const)('retains the certificate with %s', async (_label, fields) => {
        mockRecognition(undefined, undefined, undefined, fields);
        const { body } = await submitSpecimens().expect(HttpStatus.CREATED);

        expect(await processSubmittedJob(body.verificationId)).toMatchObject({
            status: 'MANUAL_REVIEW',
        });
        await expectStoredDecision(body.verificationId, 'MANUAL_REVIEW', false);
    });

    it('combines identity fields from both images before checking completeness', async () => {
        const recognize = mockRecognition(
            undefined,
            undefined,
            Response.json({ first_name: 'Bahae Eddine', mrz_lines: [] }),
        );
        const { body } = await submit()
            .attach('files', identity, 'verso.png')
            .attach('files', identity, identityName)
            .attach('files', certificate, certificateName)
            .expect(HttpStatus.CREATED);

        expect(await processSubmittedJob(body.verificationId)).toMatchObject({
            status: 'VERIFIED',
        });
        expect(recognize).toHaveBeenCalledTimes(3);
        expect(storedFiles.size).toBe(0);
    });

    it('allows another attempt when saving the decision fails', async () => {
        vi.spyOn(
            app.get(StudentVerificationRepository),
            'update',
        ).mockRejectedValueOnce(new Error('Write unavailable'));
        const { body } = await submitSpecimens().expect(HttpStatus.CREATED);
        mockRecognition();

        expect(await processSubmittedJob(body.verificationId)).toMatchObject({
            status: 'PENDING',
        });
        expect(storedFiles.size).toBe(3);
        mockRecognition();
        expect(await processSubmittedJob(body.verificationId)).toMatchObject({
            status: 'VERIFIED',
        });
        expect(storedFiles.size).toBe(0);
    });

    it.each([
        ['31/02/2026', 'MANUAL_REVIEW'],
        ['31-12-9999', 'MANUAL_REVIEW'],
        ['01-01-2000', 'REJECTED'],
        [
            new Intl.DateTimeFormat('fr-FR', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
                timeZone: 'UTC',
            }).format(new Date()),
            'VERIFIED',
        ],
        [
            new Date()
                .toISOString()
                .slice(0, 10)
                .split('-')
                .reverse()
                .join('-'),
            'VERIFIED',
        ],
    ])('checks the certificate date %s', async (date, status) => {
        mockRecognition('ZAOUCH', date);
        const { body } = await submitSpecimens().expect(HttpStatus.CREATED);
        expect(await processSubmittedJob(body.verificationId)).toMatchObject({
            status,
        });
        await expectStoredDecision(
            body.verificationId,
            status,
            status !== 'MANUAL_REVIEW',
        );
    });

    it.each([
        ['an HTTP error', () => new Response(null, { status: 503 })],
        ['a malformed response', () => Response.json({ mrz_lines: 42 })],
    ] as const)(
        'retains documents when OCR returns %s',
        async (_label, response) => {
            vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response());
            const { body } = await submitSpecimens().expect(HttpStatus.CREATED);

            expect(
                await processSubmittedJob(body.verificationId),
            ).toMatchObject({
                status: 'TECHNICAL_ERROR',
                success: false,
            });
            await expectStoredDecision(
                body.verificationId,
                'TECHNICAL_ERROR',
                false,
            );
        },
    );

    it('rolls back the request and removes uploaded files when saving documents fails', async () => {
        vi.spyOn(documents, 'create').mockRejectedValueOnce(
            new Error('Write unavailable'),
        );
        await submitSpecimens().expect(HttpStatus.INTERNAL_SERVER_ERROR);

        expect(storedFiles.size).toBe(0);
        expect(add).not.toHaveBeenCalled();
        expect(
            await StudentVerification.count({ where: { userId: student?.id } }),
        ).toBe(0);
    });

    it.skipIf(!liveOcrUrl)(
        'reads the specimen certificate with the OCR API',
        async () => {
            const form = new FormData();
            form.set(
                'file',
                new Blob([Uint8Array.from(certificate)], {
                    type: 'application/pdf',
                }),
                certificateName,
            );
            const response = await fetch(
                new URL('/ocr/school-enrollment-certificate', liveOcrUrl),
                {
                    method: 'POST',
                    body: form,
                    signal: AbortSignal.timeout(120_000),
                },
            );
            expect(response.status).toBe(200);
            expect(await response.json()).toEqual(
                expect.objectContaining({
                    first_name: expect.any(String),
                    last_name: expect.any(String),
                    university: expect.any(String),
                    academic_year: expect.any(String),
                }),
            );
        },
        125_000,
    );
});
