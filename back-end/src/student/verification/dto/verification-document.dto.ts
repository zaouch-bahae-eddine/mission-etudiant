import { type Attributes, type CreationAttributes } from 'sequelize';
import { type VerificationDocument } from '../verification-document.model.js';

export type CreateVerificationDocumentDto = Pick<
    CreationAttributes<VerificationDocument>,
    'verificationId' | 'documentType' | 'objectKey' | 'fileExtension'
>;

export type DeleteVerificationDocumentDto = Pick<
    Attributes<VerificationDocument>,
    'id'
>;

export type UpdateVerificationDocumentDto = DeleteVerificationDocumentDto &
    Partial<Omit<CreateVerificationDocumentDto, 'verificationId'>>;
