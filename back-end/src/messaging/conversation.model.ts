import { Column, DataType, Model, Table } from 'sequelize-typescript';

@Table({
    tableName: 'conversations',
    timestamps: true,
    underscored: true,
    paranoid: true,
    updatedAt: false,
})
export class Conversation extends Model {
    @Column({ type: DataType.BIGINT, primaryKey: true, autoIncrement: true })
    declare id: string;

    @Column({ type: DataType.BIGINT, allowNull: false, references: { model: 'missions', key: 'id' } })
    declare missionId: string;
}
