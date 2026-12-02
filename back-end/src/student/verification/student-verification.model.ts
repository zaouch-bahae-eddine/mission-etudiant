import {
    type CreationOptional,
    type InferAttributes,
    type InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';

const verificationStatuses = [
    'PENDING',
    'PROCESSING',
    'AUTO_CHECK_PASSED',
    'MANUAL_REVIEW',
    'RESUBMISSION_REQUIRED',
    'VERIFIED',
    'REJECTED',
    'TECHNICAL_ERROR',
] as const;

export type VerificationStatus = (typeof verificationStatuses)[number];

@Table({ tableName: 'student_verifications', timestamps: true, underscored: true })
export class StudentVerification extends Model<
    InferAttributes<StudentVerification>,
    InferCreationAttributes<StudentVerification>
> {
    @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
    declare id: CreationOptional<number>;

    @Column({
        type: DataType.BIGINT,
        allowNull: false,
        references: { model: 'users', key: 'id' },
    })
    declare userId: string | number;

    @Column({
        type: DataType.ENUM(...verificationStatuses),
        allowNull: false,
        defaultValue: 'PENDING',
    })
    declare status: CreationOptional<VerificationStatus>;

    @Column({ type: DataType.STRING(100), allowNull: true })
    declare decisionReason: string | null;

    @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 })
    declare attempts: CreationOptional<number>;

    @Column({ type: DataType.DATE, allowNull: true })
    declare processedAt: Date | null;

    @Column({ type: DataType.DATE, allowNull: true })
    declare expiresAt: Date | null;

    declare createdAt: CreationOptional<Date>;
    declare updatedAt: CreationOptional<Date>;
}
