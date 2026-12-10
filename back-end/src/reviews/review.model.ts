import { Column, DataType, Model, Table } from 'sequelize-typescript';

export enum ReviewStatus {
    PENDING = 'PENDING',
    PUBLISHED = 'PUBLISHED',
    REMOVED = 'REMOVED',
}

@Table({
    tableName: 'reviews',
    timestamps: true,
    updatedAt: false,
    underscored: true,
    indexes: [
        {
            name: 'unique_mission_reviewer',
            unique: true,
            fields: ['mission_id', 'reviewer_id'],
        },
        { name: 'idx_reviews_reviewed_id', fields: ['reviewed_id'] },
        { name: 'idx_reviews_publication', fields: ['status', 'published_at'] },
    ],
})
export class Review extends Model {
    @Column({ type: DataType.INTEGER, allowNull: false, references: { model: 'missions', key: 'id' } })
    declare missionId: number;

    @Column({ type: DataType.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } })
    declare reviewerId: number;

    @Column({ type: DataType.INTEGER, allowNull: false, references: { model: 'users', key: 'id' } })
    declare reviewedId: number;

    @Column({ type: DataType.SMALLINT, allowNull: false })
    declare rating: number;

    @Column(DataType.TEXT)
    declare comment: string | null;

    @Column({
        type: DataType.ENUM(...Object.values(ReviewStatus)),
        allowNull: false,
        defaultValue: ReviewStatus.PENDING,
    })
    declare status: ReviewStatus;

    @Column({ type: DataType.DATE, allowNull: false })
    declare publishedAt: Date;
}
