import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCanvas, loadImage } from '@scribe.js/canvas';
import { parse, type FieldRecords } from 'mrz';
import { s3ManagerService } from '../../s3/s3-manager.service.js';
import { UsersService } from '../../users/users.service.js';
import { type VerificationDocument } from './verification-document.model.js';
import { type VerificationStatus } from './student-verification.model.js';
import { StudentVerificationRepository } from './student-verification.repository.js';
import { VerificationDocumentRepository } from './verification-document.repository.js';
import scribe from 'scribe.js-ocr';

type Decision = {
    status: 'VERIFIED' | 'REJECTED' | 'MANUAL_REVIEW' | 'TECHNICAL_ERROR';
    reason: string | null;
};

@Injectable()
export class VerifyStudentIdentityService implements OnApplicationShutdown {
    private ocr?: Promise<(typeof import('scribe.js-ocr'))['default']>;

    constructor(
        private readonly studentVerificationRepo: StudentVerificationRepository,
        private readonly verificationdocument: VerificationDocumentRepository,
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
        // 1. recupére les verification document de studentVerificationId s'il est en status pending
        // La mise à jour conditionnelle réserve la demande à un seul appel et incrémente le compteur de tentatives.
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
                    await this.verificationdocument.findActiveByVerificationId(
                        studentVerificationId,
                    ),
                );
            }
            return previous?.status ?? null;
        }

        if (this.config.get<string>('STUDENT_MRZ_ENABLED') !== 'true') {
            return this.recordDecision(studentVerificationId, {
                status: 'MANUAL_REVIEW',
                reason: 'Vérification manuelle des justificatifs requise',
            });
        }

        let documents: VerificationDocument[];
        let decision: Decision;
        try {
            documents =
                await this.verificationdocument.findActiveByVerificationId(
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
        // 2. pour les documents IDENTITY_DOCUMENT qui sont des image
        // utilise s3manager service pour les recupérer les transformer d'objet aws to image lisible par scribe.js-ocr
        // retrouve les info suivate:
        // {firstName; lastName; mrz; Birthday; expirationDate; sexe;}
        // si expirationDate est dépasser rejeter le studentVerification (status) supprimer les object aws et delete8at pour documentVerification
        // rejeter avec motif de date expiré dans le motif
        // verifier le mrz avec mrz bibliothéque rejet avec motif document invalide si probléme
        const images = documents.filter(
            ({ documentType, fileExtension }) =>
                documentType === 'IDENTITY_DOCUMENT' && fileExtension !== 'pdf',
        );
        const certificates = documents.filter(
            ({ documentType, fileExtension }) =>
                documentType === 'SCHOOL_CERTIFICATE' &&
                fileExtension === 'pdf',
        );
        if (images.length === 0 || certificates.length !== 1) {
            return {
                status: 'MANUAL_REVIEW',
                reason: 'Pièces manquantes ou format inattendu',
            };
        }

        // Plusieurs photos peuvent représenter le recto et le verso. Une seule peut contenir la MRZ.
        const identities: FieldRecords[] = [];
        for (const image of images) {
            const bytes = await this.storage.downloadFile(image.objectKey);
            const fields =
                readMrz(await this.readText(bytes, image.fileExtension)) ??
                readMrz(
                    await this.readText(
                        await preprocessIdentityImage(bytes),
                        'png',
                    ),
                );
            if (fields) identities.push(fields);
        }
        const [identity] = identities;
        if (!identity)
            return {
                status: 'REJECTED',
                reason: 'Document d’identité invalide (MRZ)',
            };
        if (
            identities.some(
                ({ documentNumber }) =>
                    documentNumber !== identity.documentNumber,
            )
        ) {
            return {
                status: 'MANUAL_REVIEW',
                reason: 'Documents d\'identité différents',
            };
        }
        const expiration = mrzExpiration(identity.expirationDate, now);
        const today = isoDate(now);
        if (expiration && expiration < today) {
            return { status: 'REJECTED', reason: 'Document d’identité expiré' };
        }

        // 3. pour le document SCHOOL_CERTIFICATE pdf utilise s3manager service pour les recupérer et le convertire en pdf pour retrouver les info parscribe.js-ocr
        // info a sortire {etablisement, dateCertificat, firstName, lastName}
        // date certif dois pas depacé une ancienté de 3 mois de la date du jour acctuel
        const certificate = readCertificate(
            await this.readText(
                await this.storage.downloadFile(certificates[0].objectKey),
                'pdf',
            ),
        );
        if (certificate.date && certificate.date < threeMonthsAgo(now)) {
            return {
                status: 'REJECTED',
                reason: 'Certificat de scolarité de plus de trois mois',
            };
        }

        // 4. verification de chérence :
        // verifier firstName du user avec cele de IDENTITY_DOCUMENT et SCHOOL_CERTIFICATE avec une marge d'erreur de 2
        // date de néssance et sex
        const namesMatch =
            namesAgree(
                user.firstName,
                identity.firstName,
                certificate.firstName,
            ) &&
            namesAgree(user.lastName, identity.lastName, certificate.lastName);
        // Le compte ne stocke que les noms. La date de naissance et le sexe sont comparés
        // à la MRZ si le certificat contient ces champs. Un champ présent mais illisible déclenche une revue.
        const birthMatches =
            identity.birthDate &&
            (certificate.birthDate === undefined ||
                certificate.birthDate?.slice(2).replaceAll('-', '') ===
                    identity.birthDate);
        const sexMatches =
            (identity.sex === 'female' || identity.sex === 'male') &&
            (certificate.sex === undefined || identity.sex === certificate.sex);

        // si tout ok update student_verification to 'VERIFIED' et supprime les object ou si probleme de chérence MANUAL_REVIEW sans suppression des doc;
        // si probleme de date d'expiration soit pour le identité ou certificat de scolratié rejet avec status 'REJECTED' et supression des doc
        if (
            !expiration ||
            !certificate.institution ||
            !certificate.date ||
            certificate.date > today ||
            !namesMatch ||
            !birthMatches ||
            !sexMatches
        ) {
            return {
                status: 'MANUAL_REVIEW',
                reason: 'Informations incomplètes ou incohérentes',
            };
        }
        return { status: 'VERIFIED', reason: null };
    }

    private async readText(
        bytes: ArrayBuffer,
        fileExtension: string,
    ): Promise<string> {
        // Initialise Scribe au premier usage et partage son moteur entre les lectures.
        const input =
            fileExtension === 'pdf'
                ? { pdfFiles: [bytes] }
                : { imageFiles: [bytes] };
        const page = await scribe.openDocument(input);
        try {
            // Le contrôle porte sur le rendu des pages. Les couches de texte du PDF sont ignorées.
            await page.recognize({
                langs: ['eng'],
                ocrPages: 'all',
                usePDFText: {
                    native: { main: false, supp: false },
                    ocr: { main: false, supp: false },
                },
            });
            return await page.exportData('txt');
        } finally {
            await scribe.terminate();
        }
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
            await this.verificationdocument.delete({ id: document.id });
        }
    }

    async onApplicationShutdown(): Promise<void> {
        // Libère les workers OCR si le moteur a été chargé pendant l’exécution.
        const scribe = await this.ocr?.catch(() => undefined);
        await scribe?.terminate();
    }
}

async function preprocessIdentityImage(bytes: ArrayBuffer): Promise<ArrayBuffer> {
    const image = await loadImage(Buffer.from(bytes));
    const scale = Math.min(2, 1600 / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const margin = 12;
    const canvas = createCanvas(width + 2 * margin, height + 2 * margin);
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.filter = 'grayscale(100%) contrast(125%)';
    context.drawImage(image, margin, margin, width, height);
    return Uint8Array.from(canvas.toBuffer('image/png')).buffer;
}

function readMrz(text: string): FieldRecords | undefined {
    // Repère des lignes consécutives aux dimensions des formats MRZ pris en charge.
    // La bibliothèque valide ensuite le contenu et les chiffres de contrôle.
    const lines = text
        .toUpperCase()
        .split(/\r?\n/)
        .map((line) => line.replace(/\s/g, '').replace(/[‹«]/g, '<'));
    for (const [count, width] of [
        [3, 30],
        [2, 44],
        [2, 36],
    ]) {
        for (let index = 0; index <= lines.length - count; index++) {
            const candidate = lines.slice(index, index + count);
            if (
                !candidate.every(
                    (line) =>
                        line.length === width && /^[A-Z0-9<]+$/.test(line),
                )
            )
                continue;
            try {
                const result = parse(candidate);
                if (result.valid)
                    return {
                        ...result.fields,
                        documentNumber: result.documentNumber,
                    };
            } catch {
                continue;
            }
        }
    }
}

function isoDate(date: Date): string {
    return date.toISOString().slice(0, 10);
}

function validDate(
    year: number,
    month: number,
    day: number,
): string | undefined {
    // Vérifie que JavaScript n’a pas reporté une date impossible au mois suivant.
    const value = [
        String(year).padStart(4, '0'),
        String(month).padStart(2, '0'),
        String(day).padStart(2, '0'),
    ].join('-');
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && isoDate(date) === value
        ? value
        : undefined;
}

function mrzExpiration(
    value: string | null | undefined,
    now: Date,
): string | undefined {
    // La MRZ encode l’année sur deux chiffres. On retient l’année la plus proche de l’année en cours.
    if (!value || !/^\d{6}$/.test(value)) return;
    const year = now.getUTCFullYear();
    let expirationYear = year - (year % 100) + Number(value.slice(0, 2));
    if (expirationYear - year > 50) expirationYear -= 100;
    if (year - expirationYear > 50) expirationYear += 100;
    return validDate(
        expirationYear,
        Number(value.slice(2, 4)),
        Number(value.slice(4)),
    );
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

const months = [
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

function frenchDate(value: string): string | undefined {
    const numeric = value.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/);
    if (numeric)
        return validDate(
            Number(numeric[3]),
            Number(numeric[2]),
            Number(numeric[1]),
        );
    const written = value.match(/\b(\d{1,2})(?:er)?\s+([a-z]+)\s+(\d{4})\b/);
    if (written)
        return validDate(
            Number(written[3]),
            months.indexOf(written[2]) + 1,
            Number(written[1]),
        );
    const iso = value.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (iso) return validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
}

function withoutAccents(value: string): string {
    return value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
}

function readCertificate(text: string) {
    // Repère les libellés du certificat français et écarte les dates de délivrance ambiguës.
    const normalized = withoutAccents(text);
    const lines = normalized.split(/\r?\n/).map((line) => line.trim());
    const issueDates = new Set(
        lines.flatMap((line) => {
            const label = line.match(
                /^(?:date (?:du certificat|de delivrance|d['’]emission)\s*[:\-]?|(?:fait|delivre|etabli)(?:\s+a\b.*?)?\s+le\b|le\b)\s*(.+)$/,
            );
            const date = label && frenchDate(label[1]);
            return date ? [date] : [];
        }),
    );
    const sex = normalized
        .match(/^[ \t]*sexe[ \t]*:[ \t]*([^\r\n]*)/m)?.[1]
        ?.trim();
    const birth = normalized.match(
        /(?:date de naissance[ \t]*:|\bnee?[ \t]+le\b)[ \t]*([^\r\n]*)/,
    )?.[1];
    return {
        institution:
            /\b(?:certificat|attestation) de scolarite\b/.test(normalized) &&
            (normalized.match(
                /^[ \t]*(?:etablissement|universite|ecole)\s*:\s*([^\r\n]+)/m,
            )?.[1] ??
                lines.find((line) =>
                    /^(?:universite|ecole|institut|lycee)\b\s+\p{L}/u.test(
                        line,
                    ),
                )),
        date: issueDates.size === 1 ? [...issueDates][0] : undefined,
        firstName: normalized.match(/^[ \t]*prenoms?\s*:\s*([^\r\n]+)/m)?.[1],
        lastName: normalized.match(
            /^[ \t]*nom(?: de famille)?\s*:\s*([^\r\n]+)/m,
        )?.[1],
        birthDate:
            birth === undefined ? undefined : (frenchDate(birth) ?? null),
        sex:
            sex === undefined
                ? undefined
                : /^(f|feminin)$/.test(sex)
                  ? 'female'
                  : /^(m|masculin)$/.test(sex)
                    ? 'male'
                    : null,
    };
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
