import { Column, DataType, Model, Table } from 'sequelize-typescript';

@Table({
    tableName: 'mission_images',
    timestamps: true,
    updatedAt: false,
    underscored: true,
    indexes: [{ name: 'idx_mission_images_mission_id', fields: ['mission_id'] }],
})
export class MissionImage extends Model {
    @Column({ type: DataType.BIGINT, primaryKey: true, autoIncrement: true })
    declare id: string;

    @Column({
        type: DataType.INTEGER,
        allowNull: false,
        references: { model: 'missions', key: 'id' },
        onDelete: 'CASCADE',
    })
    declare missionId: number;

    @Column({ type: DataType.TEXT, allowNull: false })
    declare objectKey: string;

    @Column({ type: DataType.SMALLINT, allowNull: false, defaultValue: 0 })
    declare position: number;
}
