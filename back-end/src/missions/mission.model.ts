import { Table, Column, Model, DataType, DeletedAt } from 'sequelize-typescript';

export const missionStatuses = ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
export type MissionStatus = (typeof missionStatuses)[number];

@Table({
    tableName: 'missions',
    timestamps: true,
    underscored: true,
    paranoid: true,
})
export class Mission extends Model {
    @Column({
        type: DataType.INTEGER,
        allowNull: true,
        references: { model: 'mission_categories', key: 'id' },
        onDelete: 'SET NULL',
    })
    declare categoryId: number | null;

    @Column({
        type: DataType.ENUM(...missionStatuses),
        allowNull: false,
        defaultValue: 'OPEN',
    })
    declare status: MissionStatus;

    @DeletedAt
    @Column(DataType.DATE)
    declare deletedAt: Date | null;

    @Column({
        type: DataType.STRING,
        allowNull: false,
    })
    declare title: string;

    @Column({
        type: DataType.TEXT,
        allowNull: false,
    })
    declare description: string;

    @Column({
        type: DataType.DATE,
        allowNull: false,
    })
    declare datetime: Date;

    @Column({
        type: DataType.DECIMAL(10, 2),
        allowNull: false,
    })
    declare price: string;

    @Column({
        type: DataType.STRING,
        allowNull: false,
    })
    declare location: string;

    @Column({
        type: DataType.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onDelete: 'RESTRICT',
    })
    declare authorId: number;
}
