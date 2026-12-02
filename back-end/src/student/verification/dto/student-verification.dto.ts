import { type Attributes, type CreationAttributes } from 'sequelize';
import { type StudentVerification } from '../student-verification.model.js';

export type CreateStudentVerificationDto = Pick<
    CreationAttributes<StudentVerification>,
    | 'userId'
    | 'status'
    | 'decisionReason'
    | 'attempts'
    | 'processedAt'
    | 'expiresAt'
>;

export type DeleteStudentVerificationDto = Pick<
    Attributes<StudentVerification>,
    'id'
>;

export type UpdateStudentVerificationDto = DeleteStudentVerificationDto &
    Partial<Omit<CreateStudentVerificationDto, 'userId'>>;
