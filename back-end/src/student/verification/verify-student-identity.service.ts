import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { parse } from 'mrz';
import { z } from 'zod';
import { s3ManagerService } from '../../s3/s3-manager.service.js';
import { UsersService } from '../../users/users.service.js';
import { type VerificationDocument as VerificationDocumentModel } from './verification-document.model.js';
import { type VerificationStatus as VerificationStatusModel } from './student-verification.model.js';
import { StudentVerificationRepository } from './student-verification.repository.js';
import { VerificationDocumentRepository } from './verification-document.repository.js';

const ocrContentTypes = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    pdf: 'application/pdf',
} satisfies Record<VerificationDocumentModel['fileExtension'], string>;

const ocrIdentitySchema = z.object({
    first_name: z.string().nullish(),
    last_name: z.string().nullish(),
    date_of_birth: z.string().nullish(),
    expiration_date: z.string().nullish(),
    document_number: z.string().nullish(),
    nationality: z.string().nullish(),
    sex: z.string().nullish(),
    personal_number: z.string().nullish(),
    mrz_lines: z.array(z.string()).nullish(),
});

const ocrCertificateSchema = z.object({
    first_name: z.string().trim().nullish(),
    last_name: z.string().trim().nullish(),
    university: z.string().trim().nullish(),
    academic_year: z.string().trim().nullish(),
    document_date: z.string().trim().nullish(),
    study_level: z.string().trim().nullish(),
});

const frenchMonths = [
    'janvier',
    'fevrier',
    'mars',
    'avril',
    'mai',
    'juin',
    'juillet',
    'aout',
    'septembre',
    'octobre',
    'novembre',
    'decembre',
];

type Decision = {
    status: 'VERIFIED' | 'REJECTED' | 'MANUAL_REVIEW' | 'TECHNICAL_ERROR';
    reason: string | null;
};

@Injectable()
export class VerifyStudentIdentityService {
    constructor(
        private readonly studentVerificationRepo: StudentVerificationRepository,
        private readonly verificationDocumentRepo: VerificationDocumentRepository,
        private readonly storage: s3ManagerService,
        private readonly users: UsersService,
        private readonly config: ConfigService,
    ) {}

    /**
     * Traite une demande en attente et renvoie son statut.
     * Renvoie null si aucune demande ne correspond à l’identifiant.
     */
    async verify(
        studentVerificationId: number,
    ): Promise<VerificationStatusModel | null> {
        const verification = await this.studentVerificationRepo.claim(
            studentVerificationId,
        );
        if (!verification) {
            const previous = await this.studentVerificationRepo.findById(
                studentVerificationId,
            );
            if (
                previous?.status === 'VERIFIED' ||
                previous?.status === 'REJECTED'
            ) {
                // Un nouvel appel reprend le nettoyage interrompu sans relancer l’OCR.
                await this.cleanUp(
                    await this.verificationDocumentRepo.findActiveByVerificationId(
                        studentVerificationId,
                    ),
                );
            }
            return previous?.status ?? null;
        }

        let documents: VerificationDocumentModel[] = [];
        let decision: Decision;
        try {
            documents =
                await this.verificationDocumentRepo.findActiveByVerificationId(
                    studentVerificationId,
                );
            const user = await this.users.findOne(Number(verification.userId));
            if (!user) throw new Error('Missing verification user');
            decision = await this.review(documents, user, new Date());
        } catch (error) {
            console.error(
                'Error occurred while reviewing verification documents:',
                error,
            );
            // Un échec de lecture est une erreur technique. Les pièces restent disponibles pour une reprise.
            decision = {
                status: 'TECHNICAL_ERROR',
                reason: 'Erreur de lecture des documents',
            };
        }

        // Enregistre la décision avant de supprimer les pièces pour permettre une reprise du nettoyage.
        try {
            await this.recordDecision(studentVerificationId, decision);
        } catch (error) {
            await this.studentVerificationRepo.releaseClaim(
                studentVerificationId,
                verification.attempts,
            );
            throw error;
        }
        if (decision.status === 'VERIFIED' || decision.status === 'REJECTED') {
            await this.cleanUp(documents);
        }
        return decision.status;
    }

    private async review(
        documents: VerificationDocumentModel[],
        user: { firstName: string; lastName: string },
        now: Date,
    ): Promise<Decision> {
        const identityDocuments = documents.filter(
            ({ documentType, fileExtension }) =>
                documentType === 'IDENTITY_DOCUMENT' && fileExtension !== 'pdf',
        );
        const certificates = documents.filter(
            ({ documentType, fileExtension }) =>
                documentType === 'SCHOOL_CERTIFICATE' &&
                fileExtension === 'pdf',
        );
        const certificateDocument = certificates[0];
        // Les demandes déjà déposées pouvaient contenir un seul côté accompagné d’un certificat.
        if (identityDocuments.length > 2 || identityDocuments.length < (certificateDocument ? 1 : 2)
            || certificates.length > 1 || documents.length !== identityDocuments.length + certificates.length) {
            return {
                status: 'MANUAL_REVIEW',
                reason: 'Pièces manquantes ou format inattendu',
            };
        }

        const identity: z.infer<typeof ocrIdentitySchema> = {};
        for (const document of identityDocuments) {
            const { mrz_lines: mrzLines, ...fields } = ocrIdentitySchema.parse(
                await this.requestOcr(document, '/ocr/identity-card'),
            );
            for (const field of Object.keys(
                fields,
            ) as (keyof typeof fields)[]) {
                const value = fields[field]?.trim();
                if (value) identity[field] ??= value;
            }
            if (mrzLines?.some((line) => line.trim())) {
                identity.mrz_lines ??= mrzLines;
            }
        }

        if (
            !identity.mrz_lines ||
            !identity.first_name ||
            !identity.last_name ||
            !identity.date_of_birth ||
            !identity.expiration_date ||
            !identity.document_number
        ) {
            console.log(
                'mrz',
                identity.mrz_lines,
                'f',
                identity.first_name,
                'l',
                identity.last_name,
                'db',
                identity.date_of_birth,
                'exp',
                identity.expiration_date,
                'dcnum',
                identity.document_number,
            );
            return {
                status: 'MANUAL_REVIEW',
                reason: "Données d'identité ou zone MRZ illisibles",
            };
        }

        let mrz: ReturnType<typeof parse>;
        try {
            mrz = parse(
                identity.mrz_lines.map((line) => line.trim().toUpperCase()),
            );
        } catch {
            return { status: 'MANUAL_REVIEW', reason: 'Format MRZ illisible' };
        }
        if (!mrz.valid) {
            return { status: 'MANUAL_REVIEW', reason: 'Zone MRZ invalide' };
        }

        const fields = mrz.fields;
        const matchingText = [
            [fields.firstName, identity.first_name],
            [fields.lastName, identity.last_name],
            [fields.documentNumber, identity.document_number],
        ];
        for (const pair of [
            [fields.nationality, identity.nationality],
            [fields.personalNumber, identity.personal_number],
        ]) {
            // pour
            if (pair.every((value) => value?.trim())) matchingText.push(pair);
        }
        const sex = identity.sex?.trim().toUpperCase();
        const mrzSex: Record<string, string> = {
            male: 'M',
            female: 'F',
            nonspecified: 'X',
        };
        if (
            matchingText.some(
                ([expected, actual]) => !this.isIdentityTextMatch(expected, actual),
            ) ||
            !fields.birthDate ||
            fields.birthDate !== this.mrzDate(identity.date_of_birth) ||
            !fields.expirationDate ||
            fields.expirationDate !== this.mrzDate(identity.expiration_date) ||
            (sex &&
                fields.sex &&
                sex !== fields.sex.toUpperCase() &&
                sex !== mrzSex[fields.sex])
        ) {
            console.log(
                "Données de la pièce d'identité et de la MRZ différentes matching text: ",
                matchingText,
                'field',
                fields,
                'identity',
                identity,
            );
            return {
                status: 'MANUAL_REVIEW',
                reason: "Données de la pièce d'identité et de la MRZ différentes",
            };
        }

        if (!certificateDocument) {
            if (!this.isIdentityTextMatch(user.firstName, identity.first_name)
                || !this.isIdentityTextMatch(user.lastName, identity.last_name)) {
                return {
                    status: 'MANUAL_REVIEW',
                    reason: 'Nom ou prénom différent entre le compte et la pièce d’identité',
                };
            }
            return { status: 'VERIFIED', reason: null };
        }

        const certificate = ocrCertificateSchema.parse(
            await this.requestOcr(
                certificateDocument,
                '/ocr/school-enrollment-certificate',
            ),
        );
        if (
            !this.certificateNameMatches(
                certificate.first_name,
                user.firstName,
                identity.first_name,
            ) ||
            !this.certificateNameMatches(
                certificate.last_name,
                user.lastName,
                identity.last_name,
            )
        ) {
            return {
                status: 'MANUAL_REVIEW',
                reason: 'Nom ou prénom manquant ou différent sur les justificatifs',
            };
        }
        const certificateDate = this.readCertificateDate(
            certificate.document_date,
        );
        if (!certificateDate || certificateDate > this.isoDate(now)) {
            return {
                status: 'MANUAL_REVIEW',
                reason: 'Date du certificat manquante, invalide ou future',
            };
        }
        if (certificateDate < this.threeMonthsAgo(now)) {
            return {
                status: 'REJECTED',
                reason: 'Certificat de scolarité de plus de trois mois',
            };
        }

        return { status: 'VERIFIED', reason: null };
    }

    private async requestOcr(
        { objectKey, fileExtension }: VerificationDocumentModel,
        path: '/ocr/school-enrollment-certificate' | '/ocr/identity-card',
    ): Promise<unknown> {
        const bytes = await this.storage.downloadFile(objectKey);
        const baseUrl =
            this.config.get<string>('OCR_API_URL') || 'http://127.0.0.1:8001';
        const form = new FormData();
        form.set(
            'file',
            new Blob([bytes], { type: ocrContentTypes[fileExtension] }),
            'document.' + fileExtension,
        );
        const response = await fetch(baseUrl.replace(/\/+$/, '') + path, {
            method: 'POST',
            body: form,
            signal: AbortSignal.timeout(120_000),
            redirect: 'error',
        });
        if (!response.ok) {
            throw new Error('OCR API returned HTTP ' + response.status);
        }
        return response.json();
    }

    private async recordDecision(id: number, { status, reason }: Decision) {
        const updated = await this.studentVerificationRepo.update({
            id,
            status,
            decisionReason: reason,
            processedAt: new Date(),
        });
        if (!updated) throw new Error('Unable to save verification decision');
        return status;
    }

    private async cleanUp(
        documents: VerificationDocumentModel[],
    ): Promise<void> {
        for (const document of documents) {
            // Renseigne deleted_at après la suppression S3. En cas d’échec S3, la pièce reste à traiter.
            await this.storage.deleteFile(document.objectKey);
            await this.verificationDocumentRepo.delete({ id: document.id });
        }
    }

    private isoDate(date: Date): string {
        return date.toISOString().slice(0, 10);
    }

    private threeMonthsAgo(now: Date): string {
        // Soustrait trois mois calendaires et ramène le jour au dernier du mois cible si nécessaire.
        const cutoff = new Date(
            Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1),
        );
        const lastDay = new Date(
            Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth() + 1, 0),
        ).getUTCDate();
        cutoff.setUTCDate(Math.min(now.getUTCDate(), lastDay));
        return this.isoDate(cutoff);
    }

    private isIdentityTextMatch(
        expected?: string | null,
        actual?: string | null,
    ): boolean {
        const normalizedExpected = this.normalizeIdentityText(expected);
        const normalizedActual = this.normalizeIdentityText(actual);

        if (!normalizedExpected || !normalizedActual) return false;

        return (
            this.levenshteinDistance(normalizedExpected, normalizedActual) <= 1
        );
    }

    private levenshteinDistance(left: string, right: string): number {
        const previousRow = Array.from(
            { length: right.length + 1 },
            (_, index) => index,
        );

        for (let leftIndex = 1; leftIndex <= left.length; leftIndex++) {
            let previousDiagonal = previousRow[0];
            previousRow[0] = leftIndex;

            for (let rightIndex = 1; rightIndex <= right.length; rightIndex++) {
                const current = previousRow[rightIndex];
                const substitutionCost =
                    left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1;

                previousRow[rightIndex] = Math.min(
                    previousRow[rightIndex] + 1,
                    previousRow[rightIndex - 1] + 1,
                    previousDiagonal + substitutionCost,
                );
                previousDiagonal = current;
            }
        }

        return previousRow[right.length];
    }

    private mrzDate(value?: string | null): string | undefined {
        const date = value?.trim();
        if (!date) return undefined;
        if (/^\d{6}$/.test(date)) return date;
        return this.parseDate(date)?.slice(2).replaceAll('-', '');
    }

    private parseDate(value: string): string | undefined {
        const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
        const french = /^(\d{2})([/-])(\d{2})\2(\d{4})$/.exec(value);
        const date =
            iso?.[0] ?? (french && [french[4], french[3], french[1]].join('-'));
        if (!date) return undefined;
        const parsed = new Date(date + 'T00:00:00Z');
        return Number.isFinite(parsed.getTime()) &&
            this.isoDate(parsed) === date
            ? date
            : undefined;
    }

    private readCertificateDate(value?: string | null): string | undefined {
        if (!value) return undefined;
        const writtenDate = /^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/.exec(
            this.withoutAccents(value),
        );
        if (!writtenDate) return this.parseDate(value);

        const [, day, month, year] = writtenDate;
        const monthNumber = frenchMonths.indexOf(month) + 1;
        return this.parseDate(
            `${year}-${String(monthNumber).padStart(2, '0')}-${day.padStart(2, '0')}`,
        );
    }

    private certificateNameMatches(
        certificate: string | null | undefined,
        account: string,
        identity: string,
    ): boolean {
        const [accountName, identityName, certificateName] = [
            account,
            identity,
            certificate ?? '',
        ].map((name) =>
            this.withoutAccents(name).replace(/[^\p{L}]/gu, ''),
        );
        return (
            Boolean(accountName && identityName && certificateName) &&
            this.levenshteinDistance(accountName, identityName) <= 2 &&
            (certificateName === accountName ||
                certificateName === identityName)
        );
    }

    // normalizations :
    private withoutAccents(value: string): string {
        return value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
    }

    private normalizeIdentityText(value?: string | null): string {
        return this.withoutAccents(value ?? '').replace(/[\s<-]/g, '');
    }
}
