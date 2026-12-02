import {
    type CreationOptional,
    type InferAttributes,
    type InferCreationAttributes,
} from 'sequelize';
import { Column, DataType, Model, Table } from 'sequelize-typescript';

const verificationDocumentTypes = ['IDENTITY_DOCUMENT', 'SCHOOL_CERTIFICATE'] as const;
const verificationDocumentExtensions = ['pdf', 'jpg', 'jpeg', 'png'] as const;

@Table({
    tableName: 'verification_documents',
    timestamps: true,
    underscored: true,
    updatedAt: false,
})
export class VerificationDocument extends Model<
    InferAttributes<VerificationDocument>,
    InferCreationAttributes<VerificationDocument>
> {
    @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
    declare id: CreationOptional<number>;

    @Column({
        type: DataType.BIGINT,
        allowNull: false,
        references: { model: 'student_verifications', key: 'id' },
    })
    declare verificationId: string | number;

    @Column({
        type: DataType.ENUM(...verificationDocumentTypes),
        allowNull: false,
        validate: { isIn: [[...verificationDocumentTypes]] },
    })
    declare documentType: (typeof verificationDocumentTypes)[number];

    @Column({ type: DataType.TEXT, allowNull: false })
    declare objectKey: string;

    @Column({
        type: DataType.STRING(10),
        allowNull: false,
        validate: { isIn: [[...verificationDocumentExtensions]] },
    })
    declare fileExtension: (typeof verificationDocumentExtensions)[number];

    @Column({ type: DataType.DATE, allowNull: true })
    declare deletedAt: Date | null;

    declare createdAt: CreationOptional<Date>;
}
