import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { parse, type FieldRecords } from 'mrz';
import { s3ManagerService } from '../../s3/s3-manager.service.js';
import { UsersService } from '../../users/users.service.js';
import { type VerificationDocument } from './verification-document.model.js';
import { type VerificationStatus } from './student-verification.model.js';
import { StudentVerificationRepository } from './student-verification.repository.js';
import { VerificationDocumentRepository } from './verification-document.repository.js';

const ocrContentTypes = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    pdf: 'application/pdf',
} satisfies Record<VerificationDocument['fileExtension'], string>;

type OcrIdentityCardResponseType = {
    first_name: string;
    last_name: string;
    date_of_birth: string;
    nationality: string;
    sex: string;
    document_type: string;
    document_number: string;
    issuing_country: string;
    issue_date: string;
    expiration_date: string;
    personal_number: string;
    type_of_permit: string;
    mrz_lines: string[];
};

type OcrResponseType = {
    text: string;
    page_count: number;
    pages: {
        page: number;
        text: string;
        lines: { text: string; confidence: number };
    };
    processing_time_ms: number;
};

type Decision = {
    status: 'VERIFIED' | 'REJECTED' | 'MANUAL_REVIEW' | 'TECHNICAL_ERROR';
    reason: string | null;
};

@Injectable()
export class VerifyStudentIdentityService {
    constructor(
        private readonly studentVerificationRepo: StudentVerificationRepository,
        private readonly verificationdocumentRepo: VerificationDocumentRepository,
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
    ): Promise<VerificationStatus | null> {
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
                    await this.verificationdocumentRepo.findActiveByVerificationId(
                        studentVerificationId,
                    ),
                );
            }
            return previous?.status ?? null;
        }

        let documents: VerificationDocument[];
        let decision: Decision;
        try {
            documents =
                await this.verificationdocumentRepo.findActiveByVerificationId(
                    studentVerificationId,
                );
            const user = await this.users.findOne(Number(verification.userId));
            if (!user) throw new Error('Missing verification user');
            decision = await this.review(documents, user, new Date());
        } catch {
            // Un échec de lecture est une erreur technique. Les pièces restent disponibles pour une reprise.
            return this.recordDecision(studentVerificationId, {
                status: 'TECHNICAL_ERROR',
                reason: 'Erreur de lecture des documents',
            });
        }

        // Enregistre la décision avant de supprimer les pièces pour permettre une reprise du nettoyage.
        await this.recordDecision(studentVerificationId, decision);
        if (decision.status === 'VERIFIED' || decision.status === 'REJECTED') {
            await this.cleanUp(documents);
        }
        return decision.status;
    }

    private async review(
        documents: VerificationDocument[],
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
        if (identityDocuments.length === 0 || certificates.length !== 1) {
            return {
                status: 'MANUAL_REVIEW',
                reason: 'Pièces manquantes ou format inattendu',
            };
        }

        // Plusieurs photos peuvent représenter le recto et le verso. Une seule peut contenir la MRZ.
        let identities: OcrIdentityCardResponseType[] = [];
        for (const identityDocument of identityDocuments) {
            const bytes = await this.storage.downloadFile(
                identityDocument.objectKey,
            );
            const fields = await this.getOcrForIdentityDocument(
                bytes,
                identityDocument.fileExtension,
            );
            if (fields) identities.push(fields);
        }
        const [recto, verso] = identities;

        const certificate = readCertificate(
            await this.getOcrText(
                await this.storage.downloadFile(certificates[0].objectKey),
                'pdf',
            ),
            recto.first_name,
            recto.last_name,
        );

        if (certificate.firstName === '' || certificate.lastName === '') {
            return {
                status: 'REJECTED',
                reason: 'Certificat de scolarité sans nom ou prénom',
            };
        }
        if (!certificate.date || certificate.date < threeMonthsAgo(now)) {
            return {
                status: 'REJECTED',
                reason: 'Certificat de scolarité de plus de trois mois',
            };
        }

        if (!namesAgree(
            user.firstName,
            recto.first_name,
            certificate.firstName,
        ) ||
            !namesAgree(
                user.lastName,
                recto.last_name,
                certificate.lastName,
            )) {
            return {
                status: 'REJECTED',
                reason: 'Nom ou prénom de votre compte ne correspond pas au certificat ou à la pièce d\'identité',
            };
        }
        const mrzLines = recto?.mrz_lines ?? verso?.mrz_lines ?? [];
        if(!mrzLines.length) {
            return {
                status: 'REJECTED',
                reason: 'Pièce d\'identité sans zone MRZ lisible',
            };
        }
        
        const mrz = parse(mrzLines.join('\n')) as FieldRecords;
        if (mrz.firstName !== recto.first_name || mrz.lastName !== recto.last_name) {
            return {
                status: 'REJECTED',
                reason: 'Pièce d\'identité avec zone MRZ ne correspondant pas au nom ou prénom',
            };
        }

        if (mrz.birthDate !== recto.date_of_birth) {
            return {
                status: 'REJECTED',
                reason: 'Pièce d\'identité avec zone MRZ ne correspondant pas à la date de naissance',
            };
        }

        if (mrz.documentNumber !== recto.document_number) {
            return {
                status: 'REJECTED',
                reason: 'Pièce d\'identité avec zone MRZ ne correspondant pas au numéro de document',
            };
        }

        if (mrz.expirationDate !== recto.expiration_date) {
            return {
                status: 'REJECTED',
                reason: 'Pièce d\'identité avec zone MRZ ne correspondant pas à la date d\'expiration',
            };
        }

        if (mrz.nationality !== recto.nationality) {
            return {
                status: 'REJECTED',
                reason: 'Pièce d\'identité avec zone MRZ ne correspondant pas à la nationalité',
            };
        }

        if (mrz.sex !== recto.sex) {
            return {
                status: 'REJECTED',
                reason: 'Pièce d\'identité avec zone MRZ ne correspondant pas au sexe',
            };
        }

        if (mrz.personalNumber !== recto.personal_number) {
            return {
                status: 'REJECTED',
                reason: 'Pièce d\'identité avec zone MRZ ne correspondant pas au numéro personnel',
            };
        }

        return { status: 'VERIFIED', reason: null };
    }

    private async getOcrForIdentityDocument(
        bytes: ArrayBuffer,
        fileExtension: VerificationDocument['fileExtension'],
    ): Promise<OcrIdentityCardResponseType> {
        const baseUrl =
            this.config.get<string>('OCR_API_URL') || 'http://127.0.0.1:8000';
        const form = new FormData();
        form.set(
            'file',
            new Blob([bytes], { type: ocrContentTypes[fileExtension] }),
            'identity-card-doc.' + fileExtension,
        );

        const response = await fetch(
            baseUrl.replace(/\/+$/, '') + '/ocr/identity-card/viz',
            {
                method: 'POST',
                body: form,
                signal: AbortSignal.timeout(120_000),
                redirect: 'error',
            },
        );

        if (!response.ok) {
            throw new Error('OCR API returned HTTP ' + response.status);
        }

        const result: OcrIdentityCardResponseType = await response.json();

        return result;
    }

    private async getOcrText(
        bytes: ArrayBuffer,
        fileExtension: VerificationDocument['fileExtension'],
    ): Promise<string> {
        const baseUrl =
            this.config.get<string>('OCR_API_URL') || 'http://127.0.0.1:8000';
        const form = new FormData();
        form.set(
            'file',
            new Blob([bytes], { type: ocrContentTypes[fileExtension] }),
            'document.' + fileExtension,
        );

        const response = await fetch(baseUrl.replace(/\/+$/, '') + '/ocr', {
            method: 'POST',
            body: form,
            signal: AbortSignal.timeout(120_000),
            redirect: 'error',
        });

        if (!response.ok) {
            throw new Error('OCR API returned HTTP ' + response.status);
        }

        const result: OcrResponseType = await response.json();

        return result.text;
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

    private async cleanUp(documents: VerificationDocument[]): Promise<void> {
        for (const document of documents) {
            // Renseigne deleted_at après la suppression S3. En cas d’échec S3, la pièce reste à traiter.
            await this.storage.deleteFile(document.objectKey);
            await this.verificationdocumentRepo.delete({ id: document.id });
        }
    }
}

function isoDate(date: Date): string {
    return date.toISOString().slice(0, 10);
}

function threeMonthsAgo(now: Date): string {
    // Soustrait trois mois calendaires et ramène le jour au dernier du mois cible si nécessaire.
    const cutoff = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1),
    );
    const lastDay = new Date(
        Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth() + 1, 0),
    ).getUTCDate();
    cutoff.setUTCDate(Math.min(now.getUTCDate(), lastDay));
    return isoDate(cutoff);
}

function withoutAccents(value: string): string {
    return value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
}

function readCertificate(
    text: string,
    firstName: string,
    lastName: string,
): { firstName: string; lastName: string; date: string | undefined } {
    const lines = text.split(/\r?\n/).map((line) => line.trim());
    const firstNameCertificate =
        lines.find((line) => line.toUpperCase().includes(firstName.toUpperCase())) ?? '';
    const lastNameCertificate =
        lines.find((line) => line.toUpperCase().includes(lastName.toUpperCase())) ?? '';
    const dateLineCertificate = lines.find((line) =>
        /\d{2}(-|\/)\d{2}(-|\/)\d{2,4}/.test(line),
    );
    const date = dateLineCertificate
        ? new Date(dateLineCertificate).toISOString().slice(0, 10)
        : undefined;

    return { firstName: firstNameCertificate, lastName: lastNameCertificate, date };
}

function namesAgree(
    account: string,
    identity?: string | null,
    certificate?: string,
): boolean {
    // Compare le compte et les deux pièces deux à deux après normalisation des accents et séparateurs.
    if (!identity || !certificate) return false;
    const names = [account, identity, certificate].map((name) =>
        withoutAccents(name).replace(/[^\p{L}]/gu, ''),
    );
    if (names.some((name) => name.length === 0)) return false;
    const [expected, fromId, fromCertificate] = names;
    return (
        withinTwoEdits(expected, fromId) &&
        withinTwoEdits(expected, fromCertificate) &&
        withinTwoEdits(fromId, fromCertificate)
    );
}

function withinTwoEdits(left: string, right: string): boolean {
    // Calcule la distance de Levenshtein en comptant les insertions, suppressions et substitutions.
    if (Math.abs(left.length - right.length) > 2) return false;
    let previous = Array.from(
        { length: right.length + 1 },
        (_, index) => index,
    );
    for (let row = 1; row <= left.length; row++) {
        const current = [row];
        for (let column = 1; column <= right.length; column++) {
            current[column] = Math.min(
                previous[column] + 1,
                current[column - 1] + 1,
                previous[column - 1] +
                    Number(left[row - 1] !== right[column - 1]),
            );
        }
        previous = current;
    }
    return previous[right.length] <= 2;
}
