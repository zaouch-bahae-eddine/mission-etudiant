import { Column, DataType, Model, Table } from 'sequelize-typescript';

export enum MissionApplicationStatus {
    PENDING = 'PENDING',
    ACCEPTED = 'ACCEPTED',
    REJECTED = 'REJECTED',
    WITHDRAWN = 'WITHDRAWN',
}

@Table({
    tableName: 'mission_applications',
    timestamps: true,
    underscored: true,
    indexes: [
        {
            name: 'unique_mission_application',
            unique: true,
            fields: ['mission_id', 'user_id'],
        },
        { name: 'idx_mission_applications_user', fields: ['user_id'] },
    ],
})
export class MissionApplication extends Model {
    @Column({ type: DataType.BIGINT, primaryKey: true, autoIncrement: true })
    declare id: string;

    @Column({
        type: DataType.BIGINT,
        allowNull: false,
        references: { model: 'missions', key: 'id' },
        onDelete: 'CASCADE',
    })
    declare missionId: string;

    @Column({
        type: DataType.BIGINT,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onDelete: 'CASCADE',
    })
    declare userId: string;

    @Column({
        type: DataType.ENUM(...Object.values(MissionApplicationStatus)),
        allowNull: false,
        defaultValue: MissionApplicationStatus.PENDING,
    })
    declare status: MissionApplicationStatus;
}
